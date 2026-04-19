import "dotenv/config";
import mongoose from "mongoose";
import Module from "../models/Module";
import Question from "../models/Question";

const MONGO_URI =
  process.env.MONGODB_URI ?? "mongodb://localhost:27017/conversation_flow";

async function seed(): Promise<void> {
  await mongoose.connect(MONGO_URI);
  console.log("✓ Connected to MongoDB");

  // Idempotency check — skip if data already exists (safe for Docker restarts)
  const existingCount = await Module.countDocuments({});
  if (existingCount > 0) {
    console.log("✓ Seed data already present — skipping.");
    await mongoose.disconnect();
    return;
  }

  await Module.deleteMany({});
  await Question.deleteMany({});
  console.log("✓ Cleared existing data");

  // ── Create modules ────────────────────────────────────────────────────
  const onboardingModule = await Module.create({
    slug: "onboarding",
    name: "Onboarding",
    description: "Understand the user role and environment",
  });

  const goalsModule = await Module.create({
    slug: "goals",
    name: "Goals",
    description: "Capture user objectives and timeline",
  });

  // ── Create onboarding questions ───────────────────────────────────────
  const q1 = await Question.create({
    moduleId: onboardingModule._id,
    slug: "role",
    text: "What is your primary role?",
    isCheckpoint: true,
    options: [
      {
        key: "developer",
        label: "Developer",
        nextQuestionId: null,
        nextModuleSlug: null,
      },
      {
        key: "designer",
        label: "Designer",
        nextQuestionId: null,
        nextModuleSlug: null,
      },
      {
        key: "manager",
        label: "Manager",
        nextQuestionId: null,
        nextModuleSlug: "goals",
      },
    ],
  });

  const q2 = await Question.create({
    moduleId: onboardingModule._id,
    slug: "language",
    text: "What is your primary programming language?",
    isCheckpoint: false,
    options: [
      {
        key: "javascript",
        label: "JavaScript / TypeScript",
        nextQuestionId: null,
        nextModuleSlug: null,
      },
      {
        key: "python",
        label: "Python",
        nextQuestionId: null,
        nextModuleSlug: null,
      },
      {
        key: "other",
        label: "Other",
        nextQuestionId: null,
        nextModuleSlug: null,
      },
    ],
  });

  const q3 = await Question.create({
    moduleId: onboardingModule._id,
    slug: "design-tool",
    text: "What is your primary design tool?",
    isCheckpoint: false,
    options: [
      {
        key: "figma",
        label: "Figma",
        nextQuestionId: null,
        nextModuleSlug: null,
      },
      {
        key: "sketch",
        label: "Sketch",
        nextQuestionId: null,
        nextModuleSlug: null,
      },
      {
        key: "other",
        label: "Other",
        nextQuestionId: null,
        nextModuleSlug: null,
      },
    ],
  });

  const q4 = await Question.create({
    moduleId: onboardingModule._id,
    slug: "team-size",
    text: "How large is your team?",
    isCheckpoint: false,
    options: [
      {
        key: "solo",
        label: "Just me",
        nextQuestionId: null,
        nextModuleSlug: null,
      },
      {
        key: "small",
        label: "2–10 people",
        nextQuestionId: null,
        nextModuleSlug: "goals",
      },
      {
        key: "large",
        label: "10+ people",
        nextQuestionId: null,
        nextModuleSlug: "goals",
      },
    ],
  });

  // ── Create goals questions ─────────────────────────────────────────────
  const g1 = await Question.create({
    moduleId: goalsModule._id,
    slug: "primary-goal",
    text: "What is your primary goal for using this product?",
    isCheckpoint: true,
    options: [
      {
        key: "ship-faster",
        label: "Ship features faster",
        nextQuestionId: null,
        nextModuleSlug: null,
      },
      {
        key: "improve-quality",
        label: "Improve code / design quality",
        nextQuestionId: null,
        nextModuleSlug: null,
      },
    ],
  });

  const g2 = await Question.create({
    moduleId: goalsModule._id,
    slug: "timeline",
    text: "What is your timeline for achieving this goal?",
    isCheckpoint: false,
    options: [
      {
        key: "one-month",
        label: "Within a month",
        nextQuestionId: null,
        nextModuleSlug: null,
      },
      {
        key: "one-quarter",
        label: "This quarter",
        nextQuestionId: null,
        nextModuleSlug: null,
      },
      {
        key: "one-year",
        label: "This year",
        nextQuestionId: null,
        nextModuleSlug: null,
      },
    ],
  });

  // ── Wire nextQuestionId references ────────────────────────────────────
  // q1: developer → q2, designer → q3, manager → goals (already set via nextModuleSlug)
  q1.options[0].nextQuestionId = q2._id as mongoose.Types.ObjectId;
  q1.options[1].nextQuestionId = q3._id as mongoose.Types.ObjectId;
  await q1.save();

  // q2: all → q4
  q2.options[0].nextQuestionId = q4._id as mongoose.Types.ObjectId;
  q2.options[1].nextQuestionId = q4._id as mongoose.Types.ObjectId;
  q2.options[2].nextQuestionId = q4._id as mongoose.Types.ObjectId;
  await q2.save();

  // q3: all → q4
  q3.options[0].nextQuestionId = q4._id as mongoose.Types.ObjectId;
  q3.options[1].nextQuestionId = q4._id as mongoose.Types.ObjectId;
  q3.options[2].nextQuestionId = q4._id as mongoose.Types.ObjectId;
  await q3.save();

  // q4: solo → terminal (null), small/large already use nextModuleSlug

  // g1: both → g2
  g1.options[0].nextQuestionId = g2._id as mongoose.Types.ObjectId;
  g1.options[1].nextQuestionId = g2._id as mongoose.Types.ObjectId;
  await g1.save();

  // g2: all → terminal (null)

  // ── Set entry points ───────────────────────────────────────────────────
  onboardingModule.entryQuestionId = q1._id as mongoose.Types.ObjectId;
  await onboardingModule.save();

  goalsModule.entryQuestionId = g1._id as mongoose.Types.ObjectId;
  await goalsModule.save();

  console.log("✓ Seeded modules: onboarding, goals");
  console.log("✓ Seeded questions:");
  console.log("    onboarding/role          (checkpoint)");
  console.log("    onboarding/language");
  console.log("    onboarding/design-tool");
  console.log("    onboarding/team-size");
  console.log("    goals/primary-goal       (checkpoint)");
  console.log("    goals/timeline");

  await mongoose.disconnect();
  console.log("✓ Done.");
}

seed().catch((err: unknown) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
