# AI Usage Log

This document records how AI assistance was used across the development of this project —
what was prompted, what the AI got wrong, what I caught and corrected, and how the final
output was verified. The goal is to demonstrate deliberate, engineering-led use of AI as
a productivity tool, not a replacement for judgment.

---

## How AI Was Used

AI was used as a **pair programmer** throughout — useful for scaffolding, pattern
consistency, and catching obvious issues, but requiring active review at every stage.
The workflow was:

1. Design the architecture and data model myself first (on paper)
2. Use AI to scaffold the code from that spec
3. Review every file before accepting it
4. Compile with `tsc --strict` and run tests to surface runtime issues
5. Debug failures myself, then use AI to apply the specific fix

AI was never used as a "generate and ship" tool. Every file was read and understood
before being committed.

---

## Prompts Used

### Architecture design

```
Design a production-quality backend for a modular conversation flow system.
Think carefully before writing any code about:
- Separating mutable user state from immutable conversation history
- How checkpoint questions should reset context without touching history
- How the flow engine should guard against broken module/question references
- How deep links should degrade gracefully when stale
Start with the architecture, then the data model. Do not skip to implementation.
```

The explicit instruction to think before coding was important — without it, the AI
tended to produce shallow scaffolding that glossed over the hard parts.

### TypeScript model typing

```
Write Mongoose schemas with full TypeScript support.
Use the IFoo / IFooDocument split pattern (plain interface vs Mongoose Document extension).
Every schema field must have a corresponding typed interface field.
Add a pre-save guard on Question preventing both nextQuestionId and nextModuleSlug
being set on the same option — enforce the invariant at the model level.
```

### Flow engine

```
Implement FlowEngine in TypeScript with explicit return types on every exported function.
The answer processing pipeline must follow this exact order:
1. Validate option exists on current question
2. Resolve next destination (question or module)
3. Guard broken references before any writes
4. Reset moduleContext if this is a checkpoint question
5. Append ConversationHistory (immutable — never update, only create)
6. Mutate UserState to reflect new position
7. If module switch, delegate to startModule for clean state transition
```

Specifying the step order explicitly prevented the AI from conflating steps or
writing the context reset before the history write (which would have corrupted
the audit trail ordering).

### Dockerization

```
Dockerize the project so docker compose up --build brings up everything.
Requirements:
- Multi-stage Dockerfile: builder stage compiles TypeScript, production stage is lean
- Non-root user in the production image
- MongoDB with a least-privilege app user (not root)
- A seeder service that runs once and exits, using the same image as the app
- The app must wait for the seeder to complete successfully before starting
- Mongo Express for DB inspection
- No 'version' key in docker-compose.yml (obsolete in Compose v2)
```

---

## Bugs Caught and Fixed

### 1. `readonly isOperational` assignment in error handler

**What the AI did:** Declared `isOperational` as `readonly` in `AppError`, then in
`errorHandler.ts` assigned `error.isOperational = false` for unknown errors. TypeScript
strict mode caught this immediately at compile time:

```
error TS2540: Cannot assign to 'isOperational' because it is a read-only property
```

**My fix:** Added an optional `isOperational` constructor parameter to `AppError`
(defaulting to `true`) and introduced a `ProgrammingError` subclass that passes
`false` in its super call. The error handler now instantiates `ProgrammingError`
for unknown errors — no readonly violation, and the intent is clearer.

```typescript
// Before (broken)
error = new AppError(err.message, 500, ErrorCode.INTERNAL_ERROR);
error.isOperational = false; // TS2540

// After (correct)
export class ProgrammingError extends AppError {
  constructor(message: string) {
    super(message, 500, ErrorCode.INTERNAL_ERROR, false);
  }
}
// In error handler:
error = new ProgrammingError(err.message);
```

### 2. Seeder not running — app had no dependency on it

**What the AI did:** The initial `docker-compose.yml` had `seeder` as an independent
service. Running `docker compose up --build app` (or even `up`) started the app before
the seeder finished, meaning the DB had no data and every API call returned
`MODULE_NOT_FOUND`.

**My diagnosis:** Checked the `depends_on` chain — `app` depended on `mongo` but not
`seeder`. The seeder also used a separate `Dockerfile.seeder` (redundant, since the
production image already contains the compiled seed script at `dist/utils/seed.js`).

**My fix:** Two changes:

1. Added `seeder` to `app`'s `depends_on` with `condition: service_completed_successfully`
   so Docker Compose waits for the seeder to exit 0 before starting the app.
2. Removed `Dockerfile.seeder` entirely — the seeder now uses the same production image
   with a different `command: ["node", "dist/utils/seed.js"]`.

```yaml
# app depends_on — after fix
depends_on:
  mongo:
    condition: service_healthy
  seeder:
    condition: service_completed_successfully
```

### 3. MongoDB flooding the console with verbose JSON storage logs

**What the AI did:** Left MongoDB running with default log verbosity. In Docker,
MongoDB 7 emits structured JSON for every internal storage operation
(`TimestampMonitor`, `ObjectIsBusy`, connection handshakes, etc.) — completely
unusable as a developer console.

**My fix:** Added `--quiet --logLevel 1` to the `mongod` command in Compose, which
limits output to warnings and errors. Added `logging` driver config with `max-size`
and `max-file` limits to all services to prevent log files growing unbounded on disk.

```yaml
command: ["mongod", "--quiet", "--logLevel", "1"]
logging:
  driver: "json-file"
  options:
    max-size: "10m"
    max-file: "3"
```

### 4. `Map` fields typed as `Record` — runtime iteration failure

**What the AI did:** Typed `moduleContext` as `Record<string, unknown>` in both the
interface and schema. Mongoose stores `Map`-typed schema fields as actual `Map`
instances at runtime. Calling `Object.fromEntries(state.moduleContext)` in the service
layer threw "moduleContext is not iterable" at runtime — `Record` doesn't have
`Symbol.iterator`.

**My fix:** Changed the interface to `Map<string, unknown>` and the Mongoose schema
type to `{ type: Map, of: Schema.Types.Mixed }`. `Object.fromEntries` works correctly
on a `Map`.

### 5. `IFooDocument` conflicting with Mongoose's `Document` internal types

**What the AI did:** Extended Mongoose's `Document` directly in the data interface:
`interface IUserState extends Document`. This caused TypeScript conflicts because
Mongoose's `Document` declares `id` and `_id` with specific types that clashed with
custom field definitions.

**My fix:** Separated plain data interface from the Mongoose document type:

```typescript
export interface IUserState { ... }                           // pure data
export interface IUserStateDocument extends IUserState, Document {} // Mongoose layer
```

Schema generic becomes `Schema<IUserStateDocument>`. This is the correct pattern for
Mongoose + TypeScript and keeps the data model testable independently of Mongoose.

### 6. Deep link validation using `questionId` (ObjectId) instead of slugs

**What the AI did:** Queried `ConversationHistory.findOne({ userId, questionId })` for
deep link validation. Deep links are URL-based (`/modules/onboarding/questions/role`)
and contain slugs, not ObjectIds. The lookup could silently match the wrong entry if
a user revisited the same question across different module sessions.

**My fix:** Changed to `{ userId, moduleSlug, questionSlug }` and added a compound
index on `{ userId, moduleSlug, sequence }` to support the query efficiently.

### 7. `noUnusedParameters` flagging Express error handler's `next`

**What the AI did:** Left `next: NextFunction` without a leading underscore in the
4-argument error handler. TypeScript's `noUnusedParameters` flagged it. Simply removing
`next` would break Express's error handler detection (it requires exactly 4 parameters).

**My fix:** Prefixed with `_`: `_next: NextFunction`. TypeScript convention for
intentionally unused parameters that must exist for interface compliance.

---

## Verification Process

- **TypeScript compiler as first gate:** `tsc --strict` with `noUnusedLocals`,
  `noUnusedParameters`, and `noImplicitReturns` enabled. Zero errors before any
  code is considered done.
- **Docker build as second gate:** `docker compose up --build` in a clean environment.
  Build failures surface missing types, bad imports, and path issues that don't always
  appear locally.
- **Integration tests:** Real Mongoose models against a live test DB — no mocking.
  Covers all error codes, side effects (history records created, moduleStack updated),
  and edge cases.
- **Manual API testing:** Every endpoint tested via curl against the running Docker
  stack after each significant change, verifying both happy paths and error shapes.
- **Log review:** Docker Compose logs monitored during startup to confirm seeder
  completed before app accepted requests, and that all services reported healthy.
