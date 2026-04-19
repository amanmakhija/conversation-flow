# Conversation Flow Engine (TypeScript)

A production-quality backend for a **modular conversation flow system** built with
**Node.js + Express + TypeScript + MongoDB (Mongoose)**.

---

## Table of Contents

- [Architecture](#architecture)
- [Data Modeling](#data-modeling)
- [API Reference](#api-reference)
- [Design Decisions](#design-decisions)
- [Edge Case Handling](#edge-case-handling)
- [Project Structure](#project-structure)
- [Running the Project](#running-the-project)
- [API Testing (Postman Collection)](#api-testing)

---

## Architecture

```
HTTP Request
     │
     ▼
Express Router
     │
     ▼
Validation Middleware (Joi)         ← typed validated fields on Request
     │
     ▼
Controller  (HTTP in / HTTP out)    ← thin, no DB access
     │
     ▼
ConversationService                 ← orchestration + response shaping
     │
     ▼
FlowEngine                          ← core state machine
     │
     ├──► Module / Question         (read-only lookups)
     ├──► UserState                 (mutable — written on every navigation)
     └──► ConversationHistory       (append-only — written on every answer)
```

### Key Separation: State vs History

| Concern                 | Model                 | Behaviour                    |
| ----------------------- | --------------------- | ---------------------------- |
| Where is the user now?  | `UserState`           | One doc/user, mutated freely |
| What has the user done? | `ConversationHistory` | Append-only, never updated   |

`ConversationHistory` has Mongoose pre-hooks that **throw** on any update attempt,
enforcing immutability at the model level rather than by convention.

---

## Data Modeling

### Module

- `slug` — URL-safe unique identifier (deep links + option references)
- `entryQuestionId` — First question when module is started
- `isActive` — Soft delete; inactive modules are invisible to the engine

### Question

- `moduleId` — Parent module reference (indexed)
- `slug` — URL-safe, unique within module (used in deep links)
- `options[]` — Embedded array; each option has `key`, `label`, and **exactly one** of:
  - `nextQuestionId` — intra-module navigation
  - `nextModuleSlug` — inter-module switch
  - neither — terminal (end of flow)
- `isCheckpoint` — If true, answering resets `moduleContext` (never history)

A schema-level `pre('save')` hook throws if both `nextQuestionId` and `nextModuleSlug`
are set on the same option.

### UserState

- One document per user (upserted)
- `moduleContext` — `Map<string, unknown>` of data collected in current module session; reset at checkpoints
- `moduleStack` — Capped at 50 entries; records module entry points for cross-module back navigation

### ConversationHistory

- One document per answer event
- Fully **denormalised** — stores `questionText`, `selectedOptionLabel` etc. so the audit trail
  remains accurate even if question copy is edited later
- `sequence` — monotonically increasing per user; supports ordered history and `goBack`

---

## API Reference

All responses follow: `{ "status": "success" | "fail" | "error", "data": { ... } }`

Error responses include `code` (machine-readable `ErrorCode` enum value) and `message`.

### `POST /api/v1/conversations/start`

Start or re-enter a module.

```json
// Request
{ "userId": "user_abc", "moduleSlug": "onboarding" }

// Response
{
  "status": "success",
  "data": {
    "message": "Module \"Onboarding\" started.",
    "currentQuestion": {
      "id": "...",
      "slug": "role",
      "moduleSlug": "onboarding",
      "text": "What is your primary role?",
      "isCheckpoint": true,
      "options": [
        { "key": "developer", "label": "Developer" },
        { "key": "designer",  "label": "Designer" },
        { "key": "manager",   "label": "Manager" }
      ]
    },
    "moduleContext": {}
  }
}
```

### `GET /api/v1/conversations/current?userId=user_abc`

Get current question without modifying state.

### `POST /api/v1/conversations/answer`

Submit an answer.

```json
// Request
{ "userId": "user_abc", "optionKey": "developer" }

// Response — normal navigation
{
  "data": {
    "message": "Answer recorded.",
    "isTerminal": false,
    "nextQuestion": { "slug": "language", ... },
    "contextWasReset": true
  }
}

// Response — terminal
{
  "data": {
    "message": "Flow complete. No further questions.",
    "isTerminal": true,
    "nextQuestion": null
  }
}
```

### `GET /api/v1/conversations/deep-link?userId=u&moduleSlug=onboarding&questionSlug=role`

Resolve a deep link.

- Valid link → returns question, `isDeepLinkValid: true`
- Stale link → returns current active question, `isDeepLinkValid: false`, `warning` field set

Always returns HTTP 200 — client reads `isDeepLinkValid` flag rather than handling 404.

### `POST /api/v1/conversations/back`

Go back to the previous question. Reads history; never deletes it.

```json
{ "userId": "user_abc" }
```

### `GET /api/v1/conversations/history?userId=u&page=1&limit=20`

Paginated conversation history in chronological order.

### `GET /health`

Returns the health status.

```json
{
  "status": "ok"
}
```

---

## Design Decisions

**Why `optionKey` not free-text?**
Clients send a stable key (`"developer"`) rather than the display label. Labels can change
without breaking client integrations; option selection is unambiguous.

**Why `moduleStack` instead of full history replay for go-back?**
Replaying history to find the previous module is O(n) and requires re-running flow logic.
`moduleStack` records entry points at switch time — O(1) lookup.

**Why is goBack implemented as an undo operation?**
goBack is designed as an "undo last answer" operation rather than strict navigation.
This allows users to reverse decisions, including the first answer, which returns them
to the module entry point. This model provides a more intuitive user experience while
preserving a fully immutable audit trail.

**Why is `isCheckpoint` a question property, not an option property?**
A checkpoint is a flow milestone (e.g. "identity confirmed"), not the consequence of one
particular answer. Resetting context regardless of which option is chosen is the correct model.

**Why HTTP 200 for stale deep links?**
The client always gets a usable question. A 404 would force a second round trip. The
`isDeepLinkValid: false` flag gives the client full context to render appropriate UI.

**Why denormalise `questionText` in history?**
If question copy is edited after a user answers, the history must still reflect what the
user actually saw. Storing a reference alone would silently corrupt the audit trail.

**TypeScript strictness**
`tsconfig.json` enables `strict`, `noUnusedLocals`, `noUnusedParameters`, and
`noImplicitReturns`. The `ErrorCode` enum means error codes are compile-time checked —
no magic strings scattered across the codebase.

---

## Edge Case Handling

| Scenario                                           | Behaviour                                                   | Code                 |
| -------------------------------------------------- | ----------------------------------------------------------- | -------------------- |
| Invalid option key                                 | 400 with valid keys listed                                  | `INVALID_OPTION`     |
| Broken `nextQuestionId` reference                  | 404                                                         | `BROKEN_REFERENCE`   |
| Broken `nextModuleSlug` reference                  | 404                                                         | `MODULE_NOT_FOUND`   |
| Module with no entry question                      | 500                                                         | `BROKEN_REFERENCE`   |
| Terminal option (null destinations)                | 200 `isTerminal: true`                                      | —                    |
| Answer with no active session                      | 400                                                         | `NO_ACTIVE_SESSION`  |
| Go back with 0 history                             | 400                                                         | `NO_HISTORY`         |
| Go back with 1 history                             | Returns to module entry                                     |
| Stale deep link                                    | 200 with fallback + `isDeepLinkValid: false`                | `STALE_DEEP_LINK`    |
| Deep link to nonexistent question                  | 404                                                         | `QUESTION_NOT_FOUND` |
| Both `nextQuestionId` + `nextModuleSlug` on option | Schema pre-save throws                                      | —                    |
| Repeated module switching                          | `moduleStack` capped at 50; oldest entries dropped silently | —                    |

---

## Project Structure

```
conversation-flow-ts/
├── src/
│   ├── app.ts
│   ├── server.ts
│   ├── types/
│   │   └── index.ts              ← all shared interfaces + ErrorCode enum
│   ├── config/
│   │   └── database.ts
│   ├── controllers/
│   │   ├── conversationController.ts
│   │   └── adminController.ts
│   ├── services/
│   │   ├── flowEngine.ts         ← core state machine
│   │   └── conversationService.ts
│   ├── models/
│   │   ├── Module.ts
│   │   ├── Question.ts
│   │   ├── User.ts
│   │   ├── UserState.ts
│   │   └── ConversationHistory.ts
│   ├── routes/
│   │   ├── conversationRoutes.ts
│   │   └── adminRoutes.ts
│   ├── middlewares/
│   │   ├── validate.ts
│   │   ├── rateLimiter.ts
│   │   └── errorHandler.ts
│   └── utils/
│       ├── AppError.ts
│       ├── catchAsync.ts
│       ├── logger.ts
│       └── seed.ts
├── tests/
│   └── flowEngine.test.ts
├── logs/                         ← created at runtime
├── dist/                         ← TypeScript build output
├── .env.example
├── .gitignore
├── jest.config.json
├── tsconfig.json
├── package.json
├── README.md
└── AI_USAGE.md
```

---

## Seed Data

The seed script creates a sample multi-module onboarding flow:

- Module: `onboarding`
- Questions:
  - Role selection
  - Language selection
- Demonstrates:
  - Checkpoints
  - Inter-module navigation
  - Terminal flows

Run:

```bash
npm run seed
```

---

## Running the Project

### Prerequisites

- Node.js 18+
- MongoDB 6+ running locally or a MongoDB Atlas URI

### Setup

```bash
# 1. Install dependencies
npm install

# 2. Configure environment
cp .env.example .env
# Edit .env — update MONGODB_URI if needed

# 3. Create logs directory
mkdir -p logs

# 4. Seed sample data (two-module onboarding flow)
npm run seed

# 5. Start development server (ts-node-dev with hot reload)
npm run dev

# 6. Or build and run compiled JS
npm run build
npm start
```

### Quick Smoke Test

```bash
# Start onboarding module
curl -s -X POST http://localhost:3000/api/v1/conversations/start \
  -H "Content-Type: application/json" \
  -d '{"userId":"507f1f77bcf86cd799439011","moduleSlug":"onboarding"}' | jq .

# Answer as "developer"
curl -s -X POST http://localhost:3000/api/v1/conversations/answer \
  -H "Content-Type: application/json" \
  -d '{"userId":"507f1f77bcf86cd799439011","optionKey":"developer"}' | jq .

# Go back
curl -s -X POST http://localhost:3000/api/v1/conversations/back \
  -H "Content-Type: application/json" \
  -d '{"userId":"507f1f77bcf86cd799439011"}' | jq .

# Test a deep link (valid after answering once)
curl -s "http://localhost:3000/api/v1/conversations/deep-link?userId=507f1f77bcf86cd799439011&moduleSlug=onboarding&questionSlug=role" | jq .

# View history
curl -s "http://localhost:3000/api/v1/conversations/history?userId=507f1f77bcf86cd799439011" | jq .

# Health check
curl -s http://localhost:3000/health | jq .
```

### Run Tests

```bash
npm test
```

> Tests require a running MongoDB instance. The default test DB is `mongodb://localhost:27017/cf_test`.
> Set `MONGODB_URI` in your environment to override.

---

## API Testing

You can test all APIs using the provided Postman collection.

### Steps:

1. Import the collection JSON file into Postman
2. Set base URL: http://localhost:3000
3. Run requests in sequence:

- Start conversation
- Answer question
- Navigate back
- View history

### File:

`postman/postman_collection.json`
