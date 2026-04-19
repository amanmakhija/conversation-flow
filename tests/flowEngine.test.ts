import mongoose, { Types } from "mongoose";
import flowEngine from "../src/services/flowEngine";
import Module from "../src/models/Module";
import Question from "../src/models/Question";
import UserState from "../src/models/UserState";
import ConversationHistory from "../src/models/ConversationHistory";

const TEST_USER_ID = new Types.ObjectId();

// ─── DB lifecycle ──────────────────────────────────────────────────────────

beforeAll(async () => {
  const uri = process.env.MONGODB_URI ?? "mongodb://localhost:27017/cf_test";
  await mongoose.connect(uri);
});

afterAll(async () => {
  await mongoose.disconnect();
});

beforeEach(async () => {
  await Promise.all([
    Module.deleteMany({}),
    Question.deleteMany({}),
    UserState.deleteMany({}),
    ConversationHistory.deleteMany({}),
  ]);
});

// ─── Seed helpers ──────────────────────────────────────────────────────────

async function createBasicFlow() {
  const mod = await Module.create({ slug: "test-mod", name: "Test Module" });

  const q2 = await Question.create({
    moduleId: mod._id,
    slug: "q2",
    text: "Second question",
    options: [
      {
        key: "done",
        label: "Done",
        nextQuestionId: null,
        nextModuleSlug: null,
      },
    ],
  });

  const q1 = await Question.create({
    moduleId: mod._id,
    slug: "q1",
    text: "First question",
    isCheckpoint: true,
    options: [
      {
        key: "next",
        label: "Next",
        nextQuestionId: q2._id as Types.ObjectId,
        nextModuleSlug: null,
      },
    ],
  });

  mod.entryQuestionId = q1._id as Types.ObjectId;
  await mod.save();

  return { mod, q1, q2 };
}

async function createModuleSwitchFlow() {
  const mod1 = await Module.create({ slug: "module-a", name: "Module A" });
  const mod2 = await Module.create({ slug: "module-b", name: "Module B" });

  const b1 = await Question.create({
    moduleId: mod2._id,
    slug: "b1",
    text: "Module B entry",
    options: [
      { key: "ok", label: "OK", nextQuestionId: null, nextModuleSlug: null },
    ],
  });
  mod2.entryQuestionId = b1._id as Types.ObjectId;
  await mod2.save();

  const a1 = await Question.create({
    moduleId: mod1._id,
    slug: "a1",
    text: "Switch to B?",
    options: [
      {
        key: "switch",
        label: "Go to B",
        nextQuestionId: null,
        nextModuleSlug: "module-b",
      },
    ],
  });
  mod1.entryQuestionId = a1._id as Types.ObjectId;
  await mod1.save();

  return { mod1, mod2, a1, b1 };
}

// ─── startModule ───────────────────────────────────────────────────────────

describe("flowEngine.startModule", () => {
  it("places user at entry question", async () => {
    const { mod } = await createBasicFlow();
    const result = await flowEngine.startModule(TEST_USER_ID, mod.slug);

    expect(result.question.slug).toBe("q1");
    expect(result.state.currentModuleSlug).toBe("test-mod");
    expect(result.state.currentQuestionSlug).toBe("q1");
  });

  it("throws MODULE_NOT_FOUND for unknown slug", async () => {
    await expect(
      flowEngine.startModule(TEST_USER_ID, "nonexistent"),
    ).rejects.toMatchObject({ code: "MODULE_NOT_FOUND" });
  });

  it("clears moduleContext on new module start", async () => {
    const { mod } = await createBasicFlow();
    const result = await flowEngine.startModule(TEST_USER_ID, mod.slug);
    expect(result.state.moduleContext.size).toBe(0);
  });
});

// ─── processAnswer ─────────────────────────────────────────────────────────

describe("flowEngine.processAnswer", () => {
  it("advances to next question in same module", async () => {
    const { mod } = await createBasicFlow();
    await flowEngine.startModule(TEST_USER_ID, mod.slug);

    const result = await flowEngine.processAnswer(TEST_USER_ID, "next");
    expect(result.nextQuestion?.slug).toBe("q2");
    expect(result.isTerminal).toBe(false);
  });

  it("appends an immutable history record", async () => {
    const { mod } = await createBasicFlow();
    await flowEngine.startModule(TEST_USER_ID, mod.slug);
    await flowEngine.processAnswer(TEST_USER_ID, "next");

    const history = await ConversationHistory.find({ userId: TEST_USER_ID });
    expect(history).toHaveLength(1);
    expect(history[0].selectedOptionKey).toBe("next");
    expect(history[0].questionSlug).toBe("q1");
  });

  it("resets moduleContext when question is a checkpoint", async () => {
    const { mod } = await createBasicFlow();
    const started = await flowEngine.startModule(TEST_USER_ID, mod.slug);
    started.state.moduleContext.set("foo", "bar");
    await started.state.save();

    const result = await flowEngine.processAnswer(TEST_USER_ID, "next");
    expect(result.contextWasReset).toBe(true);
    expect(result.state.moduleContext.size).toBe(0);
  });

  it("marks flow as terminal when option has no next destination", async () => {
    const { mod } = await createBasicFlow();
    await flowEngine.startModule(TEST_USER_ID, mod.slug);
    await flowEngine.processAnswer(TEST_USER_ID, "next"); // → q2

    const result = await flowEngine.processAnswer(TEST_USER_ID, "done");
    expect(result.isTerminal).toBe(true);
    expect(result.nextQuestion).toBeNull();
  });

  it("throws INVALID_OPTION for unknown option key", async () => {
    const { mod } = await createBasicFlow();
    await flowEngine.startModule(TEST_USER_ID, mod.slug);

    await expect(
      flowEngine.processAnswer(TEST_USER_ID, "bad-key"),
    ).rejects.toMatchObject({ code: "INVALID_OPTION" });
  });

  it("throws NO_ACTIVE_SESSION before any module is started", async () => {
    await expect(
      flowEngine.processAnswer(TEST_USER_ID, "anything"),
    ).rejects.toMatchObject({ code: "NO_ACTIVE_SESSION" });
  });

  it("increments sequence numbers monotonically", async () => {
    const { mod } = await createBasicFlow();
    await flowEngine.startModule(TEST_USER_ID, mod.slug);
    await flowEngine.processAnswer(TEST_USER_ID, "next");
    await flowEngine.processAnswer(TEST_USER_ID, "done");

    const history = await ConversationHistory.find({
      userId: TEST_USER_ID,
    }).sort({ sequence: 1 });
    expect(history[0].sequence).toBe(1);
    expect(history[1].sequence).toBe(2);
  });
});

// ─── Module switching ───────────────────────────────────────────────────────

describe("Module switching", () => {
  it("moves user to entry question of target module", async () => {
    const { mod1 } = await createModuleSwitchFlow();
    await flowEngine.startModule(TEST_USER_ID, mod1.slug);

    const result = await flowEngine.processAnswer(TEST_USER_ID, "switch");
    expect(result.isModuleSwitch).toBe(true);
    expect(result.state.currentModuleSlug).toBe("module-b");
    expect(result.nextQuestion?.slug).toBe("b1");
  });

  it("pushes previous module position onto moduleStack", async () => {
    const { mod1 } = await createModuleSwitchFlow();
    await flowEngine.startModule(TEST_USER_ID, mod1.slug);
    const result = await flowEngine.processAnswer(TEST_USER_ID, "switch");

    expect(result.state.moduleStack).toHaveLength(1);
    expect(result.state.moduleStack[0].moduleSlug).toBe("module-a");
  });

  it("records wasModuleSwitch = true in history", async () => {
    const { mod1 } = await createModuleSwitchFlow();
    await flowEngine.startModule(TEST_USER_ID, mod1.slug);
    await flowEngine.processAnswer(TEST_USER_ID, "switch");

    const entry = await ConversationHistory.findOne({ userId: TEST_USER_ID });
    expect(entry?.wasModuleSwitch).toBe(true);
  });
});

// ─── goBack ────────────────────────────────────────────────────────────────
/**
 * goBack is treated as an undo operation:
 * - 1 history entry → return to entry question
 * - ≥2 entries → return to previous question
 */
describe("flowEngine.goBack (undo behavior)", () => {
  it("restores user to the question before the last answer", async () => {
    const { mod } = await createBasicFlow();
    await flowEngine.startModule(TEST_USER_ID, mod.slug);
    await flowEngine.processAnswer(TEST_USER_ID, "next"); // now at q2

    const result = await flowEngine.goBack(TEST_USER_ID);
    expect(result.question.slug).toBe("q1");
    expect(result.state.currentQuestionSlug).toBe("q1");
  });

  it("does NOT delete history on go back", async () => {
    const { mod } = await createBasicFlow();
    await flowEngine.startModule(TEST_USER_ID, mod.slug);
    await flowEngine.processAnswer(TEST_USER_ID, "next");
    await flowEngine.goBack(TEST_USER_ID);

    const count = await ConversationHistory.countDocuments({
      userId: TEST_USER_ID,
    });
    expect(count).toBe(1);
  });

  it("throws NO_ACTIVE_SESSION when no session exists", async () => {
    await expect(flowEngine.goBack(TEST_USER_ID)).rejects.toMatchObject({
      code: "NO_ACTIVE_SESSION",
    });
  });

  it("returns to module entry when only one history entry exists", async () => {
    const { mod } = await createBasicFlow();

    await flowEngine.startModule(TEST_USER_ID, mod.slug);
    await flowEngine.processAnswer(TEST_USER_ID, "next");

    const result = await flowEngine.goBack(TEST_USER_ID);

    expect(result.question.slug).toBe("q1");
    expect(result.state.currentQuestionSlug).toBe("q1");
  });

  it("resets context on goBack", async () => {
    const { mod } = await createBasicFlow();

    const start = await flowEngine.startModule(TEST_USER_ID, mod.slug);
    start.state.moduleContext.set("key", "value");
    await start.state.save();

    await flowEngine.processAnswer(TEST_USER_ID, "next");

    const result = await flowEngine.goBack(TEST_USER_ID);

    expect(result.state.moduleContext.size).toBe(0);
  });
});

// ─── resolveDeepLink ───────────────────────────────────────────────────────

describe("flowEngine.resolveDeepLink", () => {
  it("returns the question for a previously visited deep link", async () => {
    const { mod } = await createBasicFlow();
    await flowEngine.startModule(TEST_USER_ID, mod.slug);
    await flowEngine.processAnswer(TEST_USER_ID, "next"); // visits q1 (in history)

    const result = await flowEngine.resolveDeepLink(
      TEST_USER_ID,
      "test-mod",
      "q1",
    );
    expect(result.isDeepLinkValid).toBe(true);
    expect(result.question.slug).toBe("q1");
  });

  it("returns fallback for a stale (never-visited) deep link", async () => {
    const { mod } = await createBasicFlow();
    await flowEngine.startModule(TEST_USER_ID, mod.slug);
    // At q1 but q2 was never answered — deep link to q2 is stale

    const result = await flowEngine.resolveDeepLink(
      TEST_USER_ID,
      "test-mod",
      "q2",
    );
    expect(result.isDeepLinkValid).toBe(false);
    expect(result.fallback).toBe(true);
    expect(result.question.slug).toBe("q1"); // fallback to current active question
  });

  it("throws QUESTION_NOT_FOUND for a nonexistent question slug", async () => {
    const { mod } = await createBasicFlow();
    await expect(
      flowEngine.resolveDeepLink(TEST_USER_ID, mod.slug, "ghost-question"),
    ).rejects.toMatchObject({ code: "QUESTION_NOT_FOUND" });
  });

  it("throws MODULE_NOT_FOUND for a nonexistent module slug", async () => {
    await expect(
      flowEngine.resolveDeepLink(TEST_USER_ID, "ghost-module", "any-question"),
    ).rejects.toMatchObject({ code: "MODULE_NOT_FOUND" });
  });
});
