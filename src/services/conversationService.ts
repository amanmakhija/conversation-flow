import { Types } from 'mongoose';
import flowEngine from './flowEngine';
import ConversationHistory from '../models/ConversationHistory';
import { IQuestionDocument } from '../models/Question';
import AppError from '../utils/AppError';
import {
  ErrorCode,
  SerializedQuestion,
  StartModuleResponse,
  CurrentQuestionResponse,
  AnswerQuestionResponse,
  DeepLinkResponse,
  GoBackResponse,
  PaginatedHistory,
} from '../types';

// ─── Helper ──────────────────────────────────────────────────────────────────

function serializeQuestion(question: IQuestionDocument, moduleSlug: string): SerializedQuestion {
  return {
    id: question._id as Types.ObjectId,
    slug: question.slug,
    moduleSlug,
    text: question.text,
    isCheckpoint: question.isCheckpoint,
    options: question.options.map((o) => ({ key: o.key, label: o.label })),
  };
}

// ─── Service methods ─────────────────────────────────────────────────────────

async function startModule(userId: string, moduleSlug: string): Promise<StartModuleResponse> {
  const objectId = new Types.ObjectId(userId);
  const { state, module: mod, question } = await flowEngine.startModule(objectId, moduleSlug);
  return {
    message: `Module "${mod.name}" started.`,
    currentQuestion: serializeQuestion(question, mod.slug),
    moduleContext: Object.fromEntries(state.moduleContext),
  };
}

async function getCurrentQuestion(userId: string): Promise<CurrentQuestionResponse> {
  const objectId = new Types.ObjectId(userId);
  const state = await flowEngine.getOrCreateUserState(objectId);

  if (!state.currentQuestionId) {
    throw new AppError('No active question. Start a module first.', 400, ErrorCode.NO_ACTIVE_SESSION);
  }

  const question = await flowEngine.resolveQuestion(state.currentQuestionId);
  return {
    currentQuestion: serializeQuestion(question, state.currentModuleSlug!),
    moduleContext: Object.fromEntries(state.moduleContext),
  };
}

async function answerQuestion(userId: string, selectedOptionKey: string): Promise<AnswerQuestionResponse> {
  const objectId = new Types.ObjectId(userId);
  const result = await flowEngine.processAnswer(objectId, selectedOptionKey);

  if (result.isTerminal) {
    return {
      message: 'Flow complete. No further questions.',
      isTerminal: true,
      nextQuestion: null,
      contextWasReset: result.contextWasReset,
    };
  }

  return {
    message: result.isModuleSwitch ? 'Switched to new module.' : 'Answer recorded.',
    isTerminal: false,
    nextQuestion: serializeQuestion(result.nextQuestion!, result.state.currentModuleSlug!),
    contextWasReset: result.contextWasReset,
    moduleContext: Object.fromEntries(result.state.moduleContext),
  };
}

async function resolveDeepLink(
  userId: string,
  moduleSlug: string,
  questionSlug: string
): Promise<DeepLinkResponse> {
  const objectId = new Types.ObjectId(userId);
  const result = await flowEngine.resolveDeepLink(objectId, moduleSlug, questionSlug);

  const response: DeepLinkResponse = {
    question: serializeQuestion(result.question, moduleSlug),
    isDeepLinkValid: result.isDeepLinkValid,
  };

  if (!result.isDeepLinkValid) {
    response.warning = 'The requested deep link is stale or unvisited. Returning your last valid position.';
    response.fallbackReason = result.fallbackReason;
  }

  return response;
}

async function goBack(userId: string): Promise<GoBackResponse> {
  const objectId = new Types.ObjectId(userId);
  const { state, question } = await flowEngine.goBack(objectId);
  return {
    message: 'Moved back to previous question.',
    currentQuestion: serializeQuestion(question, state.currentModuleSlug!),
    moduleContext: Object.fromEntries(state.moduleContext),
  };
}

async function getHistory(
  userId: string,
  { page = 1, limit = 20 }: { page?: number; limit?: number } = {}
): Promise<PaginatedHistory> {
  const objectId = new Types.ObjectId(userId);
  const skip = (page - 1) * limit;

  const [entries, total] = await Promise.all([
    ConversationHistory.find({ userId: objectId })
      .sort({ sequence: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    ConversationHistory.countDocuments({ userId: objectId }),
  ]);

  return {
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
    entries: entries.map((e) => ({
      sequence: e.sequence,
      moduleSlug: e.moduleSlug,
      questionSlug: e.questionSlug,
      questionText: e.questionText,
      selectedOptionKey: e.selectedOptionKey,
      selectedOptionLabel: e.selectedOptionLabel,
      wasCheckpoint: e.wasCheckpoint,
      wasModuleSwitch: e.wasModuleSwitch,
      answeredAt: e.createdAt as unknown as Date,
    })),
  };
}

export default {
  startModule,
  getCurrentQuestion,
  answerQuestion,
  resolveDeepLink,
  goBack,
  getHistory,
};
