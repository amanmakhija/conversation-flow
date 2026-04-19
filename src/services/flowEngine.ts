import { Types } from "mongoose";
import Module, { IModuleDocument } from "../models/Module";
import Question, { IQuestionDocument } from "../models/Question";
import UserState, { IUserStateDocument } from "../models/UserState";
import ConversationHistory from "../models/ConversationHistory";
import AppError from "../utils/AppError";
import logger from "../utils/logger";
import {
  ErrorCode,
  FlowEngineStartResult,
  FlowEngineAnswerResult,
  FlowEngineGoBackResult,
  FlowEngineDeepLinkResult,
} from "../types";

const MAX_MODULE_STACK_SIZE = 50;

// ─── Private helpers ────────────────────────────────────────────────────────

async function resolveModule(slug: string): Promise<IModuleDocument> {
  const mod = await Module.findOne({ slug, isActive: true });
  if (!mod) {
    throw new AppError(
      `Module "${slug}" not found or inactive.`,
      404,
      ErrorCode.MODULE_NOT_FOUND,
    );
  }
  return mod;
}

async function resolveQuestion(
  questionId: Types.ObjectId,
  expectedModuleId?: Types.ObjectId | null,
): Promise<IQuestionDocument> {
  const question = await Question.findOne({ _id: questionId, isActive: true });
  if (!question) {
    throw new AppError(
      `Question "${questionId}" not found or inactive.`,
      404,
      ErrorCode.QUESTION_NOT_FOUND,
    );
  }
  if (expectedModuleId && !question.moduleId.equals(expectedModuleId)) {
    throw new AppError(
      `Question "${questionId}" does not belong to the expected module.`,
      409,
      ErrorCode.BROKEN_REFERENCE,
    );
  }
  return question;
}

async function getNextSequence(userId: Types.ObjectId): Promise<number> {
  const last = await ConversationHistory.findOne({ userId })
    .sort({ sequence: -1 })
    .select("sequence")
    .lean();
  return last ? (last as { sequence: number }).sequence + 1 : 1;
}

async function getOrCreateUserState(
  userId: Types.ObjectId,
): Promise<IUserStateDocument> {
  let state = await UserState.findOne({ userId });
  if (!state) {
    state = await UserState.create({ userId });
  }
  return state;
}

// ─── Exported engine functions ───────────────────────────────────────────────

/**
 * startModule: Place the user at the entry question of a module.
 * If already in another module, pushes current position onto moduleStack.
 */
async function startModule(
  userId: Types.ObjectId,
  moduleSlug: string,
  fromState?: IUserStateDocument,
): Promise<FlowEngineStartResult> {
  const mod = await resolveModule(moduleSlug);

  if (!mod.entryQuestionId) {
    throw new AppError(
      `Module "${moduleSlug}" has no entry question configured.`,
      500,
      ErrorCode.BROKEN_REFERENCE,
    );
  }

  const entryQuestion = await resolveQuestion(
    mod.entryQuestionId,
    mod._id as Types.ObjectId,
  );
  const state = fromState ?? (await getOrCreateUserState(userId));

  // Save current position to stack before switching modules
  if (
    state.currentModuleId &&
    !state.currentModuleId.equals(mod._id as Types.ObjectId)
  ) {
    state.moduleStack.push({
      moduleId: state.currentModuleId,
      moduleSlug: state.currentModuleSlug!,
      questionId: state.currentQuestionId!,
      questionSlug: state.currentQuestionSlug!,
      enteredAt: new Date(),
    });

    if (state.moduleStack.length > MAX_MODULE_STACK_SIZE) {
      state.moduleStack.shift();
    }
  }

  state.currentModuleId = mod._id as Types.ObjectId;
  state.currentModuleSlug = mod.slug;
  state.currentQuestionId = entryQuestion._id as Types.ObjectId;
  state.currentQuestionSlug = entryQuestion.slug;
  state.moduleContext = new Map();

  await state.save();

  logger.info("Module started", {
    userId,
    moduleSlug,
    questionSlug: entryQuestion.slug,
  });

  return { state, module: mod, question: entryQuestion };
}

/**
 * processAnswer: Validate the chosen option, resolve next destination,
 * handle checkpoints, append immutable history, mutate state.
 */
async function processAnswer(
  userId: Types.ObjectId,
  selectedOptionKey: string,
): Promise<FlowEngineAnswerResult> {
  const state = await getOrCreateUserState(userId);

  if (!state.currentQuestionId) {
    throw new AppError(
      "No active question. Start a module first.",
      400,
      ErrorCode.NO_ACTIVE_SESSION,
    );
  }

  const currentQuestion = await resolveQuestion(
    state.currentQuestionId,
    state.currentModuleId,
  );

  // Validate option
  const chosenOption = currentQuestion.options.find(
    (o) => o.key === selectedOptionKey,
  );
  if (!chosenOption) {
    const validKeys = currentQuestion.options.map((o) => o.key).join(", ");
    throw new AppError(
      `Invalid option "${selectedOptionKey}". Valid options: [${validKeys}].`,
      400,
      ErrorCode.INVALID_OPTION,
    );
  }

  // Resolve destination
  let nextQuestion: IQuestionDocument | null = null;
  let nextModule: IModuleDocument | null = null;
  let isModuleSwitch = false;
  let isTerminal = false;

  if (chosenOption.nextModuleSlug) {
    isModuleSwitch = true;
    nextModule = await resolveModule(chosenOption.nextModuleSlug);
    if (!nextModule.entryQuestionId) {
      throw new AppError(
        `Target module "${chosenOption.nextModuleSlug}" has no entry question.`,
        500,
        ErrorCode.BROKEN_REFERENCE,
      );
    }
    nextQuestion = await resolveQuestion(
      nextModule.entryQuestionId,
      nextModule._id as Types.ObjectId,
    );
  } else if (chosenOption.nextQuestionId) {
    nextQuestion = await resolveQuestion(
      chosenOption.nextQuestionId,
      state.currentModuleId,
    );
  } else {
    isTerminal = true;
  }

  // Handle checkpoint reset
  let contextWasReset = false;
  if (currentQuestion.isCheckpoint) {
    state.moduleContext = new Map();
    contextWasReset = true;
    logger.info("Checkpoint reached — module context reset", {
      userId,
      moduleSlug: state.currentModuleSlug,
      questionSlug: currentQuestion.slug,
    });
  }

  // Append immutable history record
  const sequence = await getNextSequence(userId);
  await ConversationHistory.create({
    userId,
    sequence,
    moduleId: state.currentModuleId,
    moduleSlug: state.currentModuleSlug,
    questionId: currentQuestion._id,
    questionSlug: currentQuestion.slug,
    questionText: currentQuestion.text,
    selectedOptionKey: chosenOption.key,
    selectedOptionLabel: chosenOption.label,
    resolvedNextQuestionId: nextQuestion ? nextQuestion._id : null,
    resolvedNextModuleSlug: nextModule ? nextModule.slug : null,
    wasCheckpoint: currentQuestion.isCheckpoint,
    wasModuleSwitch: isModuleSwitch,
  });

  // Update state
  if (isTerminal) {
    state.currentQuestionId = null;
    state.currentQuestionSlug = null;
    await state.save();
    logger.info("Flow reached terminal state", { userId });
    return { state, nextQuestion: null, isTerminal: true, contextWasReset };
  }

  if (isModuleSwitch && nextModule) {
    const result = await startModule(userId, nextModule.slug, state);
    return {
      state: result.state,
      nextQuestion: result.question,
      isTerminal: false,
      isModuleSwitch: true,
      contextWasReset: true,
    };
  }

  // Intra-module navigation
  state.currentQuestionId = nextQuestion!._id as Types.ObjectId;
  state.currentQuestionSlug = nextQuestion!.slug;
  await state.save();

  logger.info("Answer processed", {
    userId,
    fromQuestion: currentQuestion.slug,
    toQuestion: nextQuestion!.slug,
    selectedOption: selectedOptionKey,
  });

  return { state, nextQuestion, isTerminal: false, contextWasReset };
}

/**
 * goBack: Navigate to the question before the last answer.
 * Reads history, never deletes it.
 */
async function goBack(userId: Types.ObjectId): Promise<FlowEngineGoBackResult> {
  const state = await UserState.findOne({ userId });

  if (!state) {
    throw new AppError(
      "No active session found.",
      400,
      ErrorCode.NO_ACTIVE_SESSION,
    );
  }

  const history = await ConversationHistory.find({ userId }).sort({
    sequence: -1,
  }); // latest first

  // ❌ No history
  if (history.length === 0) {
    throw new AppError("No history to go back.", 400, ErrorCode.NO_HISTORY);
  }

  let targetQuestion: IQuestionDocument | null = null;

  // 🟡 CASE 1: Only one entry → go to module start
  if (history.length === 1) {
    const firstEntry = history[0];

    const module = await Module.findOne({ slug: firstEntry.moduleSlug });
    if (!module) {
      throw new AppError("Module not found.", 404, ErrorCode.MODULE_NOT_FOUND);
    }

    const entryQuestion = await Question.findById(module.entryQuestionId);
    if (!entryQuestion) {
      throw new AppError(
        "Broken reference: entry question missing.",
        500,
        ErrorCode.BROKEN_REFERENCE,
      );
    }

    state.currentModuleId = module._id;
    state.currentModuleSlug = module.slug;
    state.currentQuestionId = entryQuestion._id;
    state.currentQuestionSlug = entryQuestion.slug;

    targetQuestion = entryQuestion;
  } else {
    // 🟢 CASE 2: Normal go back
    const previousEntry = history[1];

    const prevQuestion = await Question.findOne({
      moduleId: previousEntry.moduleId,
      slug: previousEntry.questionSlug,
    });

    if (!prevQuestion) {
      throw new AppError(
        "Broken reference: previous question not found.",
        500,
        ErrorCode.BROKEN_REFERENCE,
      );
    }

    state.currentModuleId = previousEntry.moduleId;
    state.currentModuleSlug = previousEntry.moduleSlug;
    state.currentQuestionId = prevQuestion._id;
    state.currentQuestionSlug = prevQuestion.slug;

    targetQuestion = prevQuestion;
  }

  // Reset context (safe design)
  state.moduleContext = new Map();

  await state.save();

  return {
    state,
    question: targetQuestion,
  };
}

/**
 * resolveDeepLink: Validate and navigate to a deep-linked question.
 * Falls back to current active question if the link is stale.
 */
async function resolveDeepLink(
  userId: Types.ObjectId,
  moduleSlug: string,
  questionSlug: string,
): Promise<FlowEngineDeepLinkResult> {
  const mod = await resolveModule(moduleSlug);
  const question = await Question.findOne({
    moduleId: mod._id,
    slug: questionSlug,
    isActive: true,
  });

  if (!question) {
    throw new AppError(
      `Question "${questionSlug}" not found in module "${moduleSlug}".`,
      404,
      ErrorCode.QUESTION_NOT_FOUND,
    );
  }

  const state = await getOrCreateUserState(userId);

  // Check if user has previously visited this question
  const visitRecord = await ConversationHistory.findOne({
    userId,
    moduleSlug,
    questionSlug,
  }).lean();

  if (visitRecord) {
    // Valid deep link — restore position
    state.currentModuleId = mod._id as Types.ObjectId;
    state.currentModuleSlug = mod.slug;
    state.currentQuestionId = question._id as Types.ObjectId;
    state.currentQuestionSlug = question.slug;
    await state.save();

    logger.info("Deep link resolved (valid)", {
      userId,
      moduleSlug,
      questionSlug,
    });
    return { question, isDeepLinkValid: true, fallback: false };
  }

  // Stale deep link — find best fallback
  logger.warn("Stale deep link received", { userId, moduleSlug, questionSlug });

  let fallbackQuestion: IQuestionDocument | null = null;

  if (state.currentQuestionId) {
    fallbackQuestion = await Question.findOne({
      _id: state.currentQuestionId,
      isActive: true,
    });
  }

  if (!fallbackQuestion && mod.entryQuestionId) {
    fallbackQuestion = await Question.findOne({
      _id: mod.entryQuestionId,
      isActive: true,
    });
  }

  if (!fallbackQuestion) {
    throw new AppError(
      "Stale deep link and no valid fallback question found.",
      404,
      ErrorCode.STALE_DEEP_LINK,
    );
  }

  return {
    question: fallbackQuestion,
    isDeepLinkValid: false,
    fallback: true,
    fallbackReason: "STALE_DEEP_LINK",
  };
}

export default {
  startModule,
  processAnswer,
  goBack,
  resolveDeepLink,
  getOrCreateUserState,
  resolveModule,
  resolveQuestion,
};
