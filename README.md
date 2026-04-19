# Conversation Flow Engine (TypeScript)

A production-quality backend for a **modular conversation flow system** built with
**Node.js + Express + TypeScript + MongoDB (Mongoose)** — fully containerised with Docker.

---

## Table of Contents

- [Architecture](#architecture)
- [Data Modeling](#data-modeling)
- [API Reference](#api-reference)
- [Design Decisions](#design-decisions)
- [Edge Case Handling](#edge-case-handling)
- [Project Structure](#project-structure)
- [Running with Docker](#running-with-docker)
- [Running Locally (without Docker)](#running-locally-without-docker)
- [API Testing](#api-testing)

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
{ "userId": "507f1f77bcf86cd799439011", "moduleSlug": "onboarding" }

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

Get the current question without modifying state.

### `POST /api/v1/conversations/answer`

Submit an answer to the current question.

```json
// Request
{ "userId": "507f1f77bcf86cd799439011", "optionKey": "developer" }

// Response — normal navigation
{
  "data": {
    "message": "Answer recorded.",
    "isTerminal": false,
    "nextQuestion": { "slug": "language", "..." : "..." },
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

- Valid link → returns the question, `isDeepLinkValid: true`
- Stale link → returns current active question, `isDeepLinkValid: false`, `warning` field set

Always returns HTTP 200 — client reads `isDeepLinkValid` flag rather than handling 404.

### `POST /api/v1/conversations/back`

Go back to the previous question. Reads history; never deletes it.

```json
{ "userId": "507f1f77bcf86cd799439011" }
```

### `GET /api/v1/conversations/history?userId=u&page=1&limit=20`

Paginated conversation history in chronological order.

### `GET /health`

Returns server health status.

```json
{ "status": "ok", "timestamp": "2026-04-19T10:00:00.000Z" }
```

---

## Design Decisions

**Why `optionKey` not free-text?**
Clients send a stable key (`"developer"`) rather than the display label. Labels can change
without breaking client integrations; option selection is unambiguous.

**Why `moduleStack` instead of full history replay for go-back?**
Replaying history to find the previous module is O(n) and requires re-running flow logic.
`moduleStack` records entry points at switch time — O(1) lookup.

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
| Go back with 1 history entry                       | 200 → returns module entry question                         | —                    |
| Stale deep link                                    | 200 with fallback + `isDeepLinkValid: false`                | `STALE_DEEP_LINK`    |
| Deep link to nonexistent question                  | 404                                                         | `QUESTION_NOT_FOUND` |
| Both `nextQuestionId` + `nextModuleSlug` on option | Schema pre-save throws                                      | —                    |
| Repeated module switching                          | `moduleStack` capped at 50; oldest entries dropped silently | —                    |

---

## Project Structure

```
conversation-flow-ts/
├── docker/
│   ├── mongo-init.js         ← creates least-privilege app DB user on first start
│   └── mongod.conf           ← MongoDB config (suppresses verbose log noise)
├── src/
│   ├── app.ts
│   ├── server.ts
│   ├── types/
│   │   └── index.ts          ← all shared interfaces + ErrorCode enum
│   ├── config/
│   │   └── database.ts
│   ├── controllers/
│   │   ├── conversationController.ts
│   │   └── adminController.ts
│   ├── services/
│   │   ├── flowEngine.ts     ← core state machine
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
├── logs/                     ← created at runtime by the app container
├── dist/                     ← TypeScript build output (generated, not committed)
├── Dockerfile                ← multi-stage build; also used by the seeder
├── docker-compose.yml        ← runs all 4 services with one command
├── .env                      ← environment variables (pre-filled with safe defaults)
├── .env.example
├── .dockerignore
├── .gitignore
├── jest.config.json
├── tsconfig.json
├── package.json
├── README.md
└── AI_USAGE.md
```

---

## Running with Docker

This is the recommended way to run the project. A single command starts everything:
MongoDB, the seeder, the API server, and a Mongo Express DB browser.

### Prerequisites

- [Docker Desktop](https://www.docker.com/products/docker-desktop/) (or Docker Engine + Compose plugin)

### Start everything

```bash
# Configure environment
cp .env.example .env

docker compose up --build
```

That's it. Docker will automatically:

1. Pull MongoDB 7 and Mongo Express images
2. Build the app image (compiles TypeScript inside the container)
3. Start MongoDB and wait until it's healthy
4. Run the seeder — inserts the sample two-module flow, then exits
5. Start the API server (only after the seeder completes successfully)
6. Start Mongo Express for DB browsing

### Access points

| Service           | URL                          | Notes                              |
| ----------------- | ---------------------------- | ---------------------------------- |
| **API**           | http://localhost:3000        | Main application                   |
| **Health check**  | http://localhost:3000/health | Should return `{ "status": "ok" }` |
| **Mongo Express** | http://localhost:8081        | Login: `admin` / `admin123`        |

### Useful commands

```bash
# Start all services (detached — runs in background)
docker compose up --build -d

# View live logs
docker compose logs -f

# View logs for a specific service only
docker compose logs -f app
docker compose logs -f seeder

# Stop all containers (preserves DB data)
docker compose down

# Stop and wipe all data (full clean slate)
docker compose down -v

# Rebuild and restart only the app (after code changes)
docker compose up --build app

# Open a shell inside the running app container
docker compose exec app sh
```

### Environment variables

All defaults are pre-configured in `.env` and work out of the box.
Edit `.env` to customise ports, credentials, or log levels:

```env
APP_PORT=3000          # API port on your host machine
ME_PORT=8081           # Mongo Express port on your host machine

MONGO_ROOT_USER=admin          # MongoDB root user (admin tasks only)
MONGO_ROOT_PASSWORD=secret
MONGO_APP_USER=cfuser          # Least-privilege app user
MONGO_APP_PASSWORD=cfpassword

LOG_LEVEL=info         # debug | info | warn | error
```

### Docker services explained

| Container          | Image                 | Role                                           |
| ------------------ | --------------------- | ---------------------------------------------- |
| `cf_mongo`         | `mongo:7.0`           | Database; persists data in a named volume      |
| `cf_seeder`        | App image             | Runs `seed.js` once on first start, then exits |
| `cf_app`           | App image             | API server; waits for seeder to finish         |
| `cf_mongo_express` | `mongo-express:1.0.2` | Web UI for browsing the DB                     |

The seeder is **idempotent** — if you restart without `down -v`, it detects existing
data and exits immediately without re-seeding.

---

## Running Locally (without Docker)

### Prerequisites

- Node.js 18+
- MongoDB 6+ running locally or a MongoDB Atlas URI

### Setup

```bash
# 1. Install dependencies
npm install

# 2. Configure environment
cp .env.example .env
# Edit .env — set MONGODB_URI to your local MongoDB

# 3. Create logs directory
mkdir -p logs

# 4. Seed sample data
npm run seed

# 5. Start with hot reload
npm run dev

# 6. Or build and run compiled output
npm run build && npm start
```

### Run tests

```bash
npm test
```

> Tests require a running MongoDB instance. Default: `mongodb://localhost:27017/cf_test`.
> Override with the `MONGODB_URI` environment variable.

---

## API Testing

### Quick smoke test (curl)

Run these in order after `docker compose up --build`:

```bash
# 1. Start the onboarding module
curl -s -X POST http://localhost:3000/api/v1/conversations/start \
  -H "Content-Type: application/json" \
  -d '{"userId":"507f1f77bcf86cd799439011","moduleSlug":"onboarding"}' | jq .

# 2. Answer as "developer"
curl -s -X POST http://localhost:3000/api/v1/conversations/answer \
  -H "Content-Type: application/json" \
  -d '{"userId":"507f1f77bcf86cd799439011","optionKey":"developer"}' | jq .

# 3. Get current question
curl -s "http://localhost:3000/api/v1/conversations/current?userId=507f1f77bcf86cd799439011" | jq .

# 4. Go back to the previous question
curl -s -X POST http://localhost:3000/api/v1/conversations/back \
  -H "Content-Type: application/json" \
  -d '{"userId":"507f1f77bcf86cd799439011"}' | jq .

# 5. Resolve a deep link (valid — role was already answered)
curl -s "http://localhost:3000/api/v1/conversations/deep-link?userId=507f1f77bcf86cd799439011&moduleSlug=onboarding&questionSlug=role" | jq .

# 6. View full conversation history
curl -s "http://localhost:3000/api/v1/conversations/history?userId=507f1f77bcf86cd799439011" | jq .

# 7. Health check
curl -s http://localhost:3000/health | jq .
```

### Postman

Import `postman/postman_collection.json` into Postman and set the base URL to
`http://localhost:3000`. Run the requests in sequence to walk through a full conversation flow.
