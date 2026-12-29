# Muse Weight & Food Tracker Write API & Scoped Tokens

Design document for adding authenticated read/write food-logging access (`GET /summary`, `GET /foods`, `POST /foods`, `PATCH /foods/:id`, `GET /custom-foods`, `POST /custom-foods`, `PATCH /custom-foods/:id`) so Muse can record foods eaten via chat/voice, using per-person `uid`-bound scoped bearer tokens, optimistic concurrency, idempotency, rate limiting, and atomic audit logging.

- **Status:** Proposed design (2026-12-29) — Phase A (Food Read/Write + Custom Foods + Daily Summary) ready to build; Phase B (Exercise, Weigh-Ins, Water/Daily Status) and Phase C (Kathy rollout) deferred
- **Related:** [README](../README.md) | [Firestore Data Blueprint](../firebase-blueprint.json) | [Firestore Security Rules](../firestore.rules)
- **Scope decision:** Build and prove Phase A food logging + the `uid`-bound scoped token model with Tom's Muse first. Revisit Phase B (exercise, weigh-ins, water/done logging) and Phase C (Kathy's isolated account) only after Phase A is proven live.

---

## 1. Architecture & Isolation

- **Dedicated Cloud Function v2 (`museWeightApi`):** Completely separate from `museShoppingApi` in project `shopping-list-c3ab2`
  - Region: `us-central1`
  - Runtime: Node.js 22
  - Memory / Scaling: `256MiB`, `maxInstances: 2`, `concurrency: 20`
  - Access: `invoker: "public"`, `cors: false` (server-to-server; auth enforced in code via Bearer token)
  - Base URL: `https://us-central1-shopping-list-c3ab2.cloudfunctions.net/museWeightApi`
- **Dedicated keyless runtime service account:**
  - `muse-weight-writer@shopping-list-c3ab2.iam.gserviceaccount.com`
  - **Zero user-managed keys** (never run `gcloud iam service-accounts keys create`).
- **Real-time PWA sync:** Calora's `AppContext.tsx` subscribes via Firestore `onSnapshot` on `weight_food_entries` (and `weight_custom_foods`, `weight_profiles`, `weight_daily_status`, `weight_entries`, `weight_exercise_entries`) filtered by `where('ownerId', '==', uid)`, so entries written by Muse appear immediately in `https://www.tomweissinger.com/weight/`.

> **Important GCP IAM caveat:** Cloud Firestore IAM (`roles/datastore.user`) is **database-scoped, not collection-scoped**, and the Admin SDK bypasses `firestore.rules`. Because Calora shares the `(default)` Firestore database in `shopping-list-c3ab2` with the Shopping List PWA, least privilege is enforced in **two layers**:
> 1. **IAM layer:** Grant only `roles/datastore.user`, `roles/logging.logWriter`, and secret-scoped `roles/secretmanager.secretAccessor` on **`MUSE_WEIGHT_API_TOKENS` only** (never `MUSE_SHOPPING_API_TOKENS`, never Firebase Admin, Editor, or Owner; no static keys).
> 2. **Code layer:** Hardcode allowed collection constants (`weight_food_entries`, `weight_custom_foods`, `weight_profiles`, `weight_daily_status`, `weight_entries`, `weight_exercise_entries`, plus internal `weight_audit_log`, `weight_idempotency`, `weight_rate_limits`), **never** touch `shopping_*`, bind **every** read and write strictly to `ownerId === principal.uid` (return `404` on cross-user document access to avoid existence probing), validate `:id` against `/^[A-Za-z0-9_-]{1,128}$/`, enforce strict request field allowlists, and never hard-delete documents in Phase A.

---

## 2. Per-Person Scoped Bearer Tokens

Store a JSON array of token records in Secret Manager under **`MUSE_WEIGHT_API_TOKENS`**. Only **SHA-256 hashes** are stored server-side; raw tokens are 256-bit random values (`openssl rand -hex 32`) entered exclusively through each Muse's Secure Vault entry card (never pasted in chat, never committed to git).

### Record Schema

```json
[
  {
    "id": "tom-muse-weight-2026-12",
    "principal": "tom",
    "label": "Tom's Muse (Calora)",
    "uid": "<tom-firebase-auth-uid>",
    "initials": "TW",
    "timezone": "America/New_York",
    "sha256": "<64-char hex sha256>",
    "scopes": ["read", "log_food", "edit_food", "manage_custom_foods"],
    "active": true
  }
]
```

- `uid` is the authoritative Firebase Auth UID in `shopping-list-c3ab2` and is **never** accepted from request payloads or query parameters.
- `timezone` (IANA time zone) is used only to resolve the default calendar date (`YYYY-MM-DD`) when a read request omits `date`.

### Scopes & Auth Rules

- **Phase A valid scopes:** `read`, `log_food`, `edit_food`, `manage_custom_foods`.
  - Tom's Phase A token receives all four Phase A scopes.
- **Reserved Phase B scopes (rejected or unused until Phase B ships):** `log_weight`, `log_exercise`, `log_water`, `mark_done`.
- **Constant-time lookup:** Hash the presented `Authorization: Bearer <token>` with SHA-256 and compare against **all** active records using `crypto.timingSafeEqual` (no early exit on mismatch).
- **Auth errors:**
  - Missing, non-`Bearer`, invalid, or inactive token → `401 Unauthorized` `{ "error": "unauthorized" }`
  - Valid token lacking required scope(s) → `403 Forbidden` `{ "error": "forbidden", "requiredScopes": [...] }` (lists only the missing scope(s))
- **Independent revocation & rotation:** To revoke or rotate one principal, set `"active": false` or replace only that entry's `sha256` in `MUSE_WEIGHT_API_TOKENS` and redeploy — other principals are unaffected.
  - *Runbook note:* **Revocation is complete only after redeploying `museWeightApi` and verifying a `401` with the revoked token.**
- **Server-stamped identity:** `ownerId` is always derived from `principal.uid`, never accepted from the request body. Every audit entry records `principalId`, `principal`, `uid`, and `initials`.

---

## 3. Phase A — HTTP API Contract

- **All responses** include `Cache-Control: no-store`.
- **Body guards (`POST`, `PATCH`):**
  - Require `Content-Type: application/json` (`415` otherwise).
  - Max body size: **`16 KiB`** (`413` otherwise).
  - **Reject unknown fields** (`400 Bad Request`) to prevent arbitrary Firestore field injection or spoofing `ownerId`, `version`, `createdAt`, or `updatedAt`.
- **App Schema Parity (verified 2026-12-29 against `src/types.ts`, `src/context/AppContext.tsx`, `src/components/AddFoodModal.tsx`, `src/components/MealSection.tsx`, `firebase-blueprint.json`, & `firestore.rules`):**
  - **Native Firestore `Timestamp`s:** Calora stores `createdAt` and `updatedAt` as native Firestore `Timestamp`s (enforced by `firestore.rules`), **not** ISO strings. The API writes native `Timestamp`s to Firestore and serializes them to ISO 8601 strings in JSON responses.
  - **Nutrition totals vs. per-serving semantics:**
    - `weight_food_entries` stores **total** nutrition for the logged `servingAmount` (for example, 2 large eggs stores `servingAmount: 2, calories: 144`, **not** `72`).
    - `weight_custom_foods` stores nutrition **per `servingSize` of `servingUnit`**.
  - **Strict numeric types (matching `firestore.rules` and `AppContext.tsx`):**
    - `calories` (`0..10000`) and `sodiumMg` (`0..50000`) MUST be stored as **integers** (`isIntInRange` in `firestore.rules`).
    - `servingAmount` (`0.05..1000`) and `servingSize` (`0.05..5000`) are rounded to 2 decimal places.
    - `proteinG`, `carbsG`, `fatG` (`0..1000`) and `satFatG`, `fiberG` (`0..500`) are rounded to 1 decimal place.
  - **`version` field & prerequisite rule update:** Positive integer incremented per API write (backfilled as `1` on read/write for docs missing it). Before deploying `museWeightApi`, `firestore.rules` MUST allow an optional positive integer `version` on `weight_food_entries` and `weight_custom_foods` so edits made in the web app to Muse-logged items continue passing `hasOnlyAllowedFields`.

### `GET /summary` (scope: `read`)

Returns a single-day snapshot so Muse can answer *"how many calories/protein do I have left?"* and confirm daily totals right after logging.

Query parameters:
- `date`: optional `YYYY-MM-DD` (defaults to today in `principal.timezone`). Invalid date or unknown params → `400 Bad Request`.

Returns `200 OK`:
- `date`, `generatedAt` (ISO string)
- `budget`: `{ dailyCalorieBudget, addExerciseBonus, exerciseCaloriesBurned, effectiveBudget, foodCalories, remainingCalories }`
  - `effectiveBudget = dailyCalorieBudget + (addExerciseBonus ? exerciseCaloriesBurned : 0)`
  - `remainingCalories = effectiveBudget - foodCalories`
- `nutrients`: `{ proteinG, carbsG, fatG, satFatG, sodiumMg, fiberG }` alongside profile targets (`proteinGoalG`, `satFatLimitG`, `sodiumLimitMg`, `fiberGoalG`, `carbsPct`, `fatPct`, `proteinPct`)
- `meals`: breakdown keyed by `breakfast`, `lunch`, `dinner`, `snacks` (`count`, `calories`, `proteinG`, `carbsG`, `fatG`, `satFatG`, `sodiumMg`, `fiberG`)
- `dailyStatus`: `{ isDoneLogging, waterOz, waterGoalOz }` (defaults cleanly if no `weight_daily_status` doc exists yet for `date`)
- `hasSavedProfile`: boolean (when `false`, uses Calora's safe default targets)

### `GET /foods` (scope: `read`)

Supports one mutually exclusive date filter (invalid combinations or unknown params return `400 Bad Request`):
- `date`: single `YYYY-MM-DD`
- `days`: integer `1..90` (default `1`, ending today in `principal.timezone`)
- `from` and `to`: inclusive `YYYY-MM-DD` range (max **90-day** span, `from <= to`)

Additional optional filters:
- `mealType`: `breakfast` | `lunch` | `dinner` | `snacks`
- `limit`: integer `1..500` (default `200`)

Serialization & sorting:
- Queries `weight_food_entries` strictly scoped to `where('ownerId', '==', principal.uid)` plus date bounds (requires composite index `(ownerId ASC, date ASC)`).
- Normalizes `createdAt` and `updatedAt` to ISO 8601 strings; backfills `version: 1` when missing.
- Sorts by `date` descending, meal order (`breakfast`, `lunch`, `dinner`, `snacks`), then `name` ascending.

Returns `200 OK` `{ "from": "<YYYY-MM-DD>", "to": "<YYYY-MM-DD>", "count": <number>, "generatedAt": "<ISO string>", "items": [...] }` with authoritative `id: doc.id`.

### `POST /foods` (scope: `log_food`, requires `Idempotency-Key`)

Allowed body fields (matching `WeightFoodEntry`):

| Field | Required | Type / Limit | Default |
| :--- | :---: | :--- | :--- |
| `date` | Yes | valid calendar `YYYY-MM-DD` | — |
| `mealType` | Yes | enum: `breakfast` \| `lunch` \| `dinner` \| `snacks` (accepts `"snack"` alias) | — |
| `name` | Yes | string, trimmed `1..120` chars | — |
| `brand` | No | string, `<=80` chars | `""` |
| `servingUnit` | No | string, trimmed `1..40` chars | `"serving"` |
| `servingAmount` | No | number, `0.05..1000` (rounded to 2 decimals) | `1` |
| `calories` | Yes | integer, `0..10000` (total for `servingAmount`) | — |
| `proteinG` | No | number, `0..1000` (rounded to 1 decimal) | `0` |
| `carbsG` | No | number, `0..1000` (rounded to 1 decimal) | `0` |
| `fatG` | No | number, `0..1000` (rounded to 1 decimal) | `0` |
| `satFatG` | No | number, `0..500` (rounded to 1 decimal) | `0` |
| `sodiumMg` | No | integer, `0..50000` | `0` |
| `fiberG` | No | number, `0..500` (rounded to 1 decimal) | `0` |
| `isQuickAdd` | No | boolean | `false` |

Server initializes:
- `id`: server-generated Firestore auto-ID (`db.collection("weight_food_entries").doc()`, never caller-supplied; preserved on idempotent replays)
- `ownerId: principal.uid`
- `version: 1`
- `createdAt`, `updatedAt`: native Firestore `Timestamp` (serialized as ISO 8601 strings in the response)

Responses:
- `201 Created` `{ "item": { ... } }` on first creation
- `200 OK` with header `Idempotency-Replayed: true` and `{ "item": <live item> }` on identical replay (reads current `weight_food_entries/{docId}` inside the transaction; falls back to stored snapshot if the doc was deleted externally)
- `409 Conflict` `{ "error": "idempotency_key_conflict" }` if the same `Idempotency-Key` is reused with a different canonical normalized payload

### `PATCH /foods/:id` (scope: `edit_food`, optional `If-Match`)

- `:id` must match `/^[A-Za-z0-9_-]{1,128}$/` (`400` otherwise).
- Ownership check inside transaction: if doc does not exist **or** `doc.ownerId !== principal.uid`, return `404 Not Found` `{ "error": "not_found" }` (never leak another user's document existence).
- Optional header `If-Match: <version>` (accepts integer or quoted integer, e.g., `3` or `"3"`; malformed → `400 invalid_if_match`).
  - If present and unequal to the item's current `version` inside the transaction, writes **nothing** (no audit entry) and returns `409 Conflict` `{ "error": "version_conflict", "currentVersion": <n> }`.
- At least one allowed field is required (`400` otherwise).
- Allowed fields: `date`, `mealType`, `name`, `brand`, `servingUnit`, `servingAmount`, `calories`, `proteinG`, `carbsG`, `fatG`, `satFatG`, `sodiumMg`, `fiberG`, `isQuickAdd`.
- **No-op detection:** If normalized updates produce zero effective field changes, return `200 OK` with the unchanged item without bumping `version`, writing an audit entry, or consuming write rate-limit quota.
- Responses:
  - `200 OK` `{ "item": { ... } }` (with `version` incremented by `1` and `updatedAt` refreshed on actual changes)
  - `404 Not Found` `{ "error": "not_found" }`
  - `409 Conflict` `{ "error": "version_conflict", "currentVersion": <n> }` on stale `If-Match`

### `GET /custom-foods` (scope: `read`)

Lets Muse look up the user's saved foods and favorites before falling back to generic nutrition estimates.

Query parameters (unknown/invalid params return `400 Bad Request`):
- `q`: optional string, trimmed `<=80` chars (case-insensitive substring match against `name` and `brand`)
- `favoritesOnly`: optional boolean (`true` | `false`, default `false`)
- `category`: optional enum (`breakfast` | `protein` | `grains` | `produce` | `dairy` | `snacks` | `beverages` | `meals` | `other`)
- `limit`: optional integer `1..500` (default `200`)

Returns `200 OK` `{ "count": <number>, "generatedAt": "<ISO string>", "items": [...] }` scoped strictly to `principal.uid`, sorted by `isFavorite` descending then `name` ascending.

### `POST /custom-foods` (scope: `manage_custom_foods`, requires `Idempotency-Key`)

Allowed body fields (matching `WeightCustomFood`, storing nutrition **per `servingSize` of `servingUnit`**):

| Field | Required | Type / Limit | Default |
| :--- | :---: | :--- | :--- |
| `name` | Yes | string, trimmed `1..120` chars | — |
| `brand` | No | string, `<=80` chars | `""` |
| `category` | No | enum: `breakfast` \| `protein` \| `grains` \| `produce` \| `dairy` \| `snacks` \| `beverages` \| `meals` \| `other` | `"other"` |
| `servingSize` | No | number, `0.05..5000` (rounded to 2 decimals) | `1` |
| `servingUnit` | No | string, trimmed `1..40` chars | `"serving"` |
| `calories` | Yes | integer, `0..10000` | — |
| `proteinG` | No | number, `0..1000` (rounded to 1 decimal) | `0` |
| `carbsG` | No | number, `0..1000` (rounded to 1 decimal) | `0` |
| `fatG` | No | number, `0..1000` (rounded to 1 decimal) | `0` |
| `satFatG` | No | number, `0..500` (rounded to 1 decimal) | `0` |
| `sodiumMg` | No | integer, `0..50000` | `0` |
| `fiberG` | No | number, `0..500` (rounded to 1 decimal) | `0` |
| `isFavorite` | No | boolean | `false` |

Server initializes `id`, `ownerId: principal.uid`, `version: 1`, and native Firestore `Timestamp`s for `createdAt`/`updatedAt`. Idempotency and response codes (`201`, `200` + `Idempotency-Replayed: true`, `409`) match `POST /foods`.

### `PATCH /custom-foods/:id` (scope: `manage_custom_foods`, optional `If-Match`)

Same `:id` regex validation, owner check (`404` on missing or cross-user doc), optional `If-Match` optimistic concurrency, at-least-one-field requirement, and no-op handling as `PATCH /foods/:id`. Allowed fields match `POST /custom-foods`.

### Unsupported Methods / No Hard Delete

- There is **no `DELETE` route** in Phase A.
- `DELETE /foods/:id`, `DELETE /custom-foods/:id`, and any unsupported method return `405 Method Not Allowed` with an accurate `Allow` header.

---

## 4. Normalization, Canonicalization & Muse Responsibilities

### Server-side deterministic rules

Applied on `POST` and `PATCH` before computing `requestHash` and diffs:

1. Trim leading/trailing whitespace and collapse internal whitespace runs to single spaces on all string fields.
2. Lowercase `mealType` and normalize `"snack"` → `"snacks"`.
3. Capitalize the first character of `name`.
4. If `brand` is non-empty and `name` starts with `<brand> ` (case-insensitive) or ends with ` (<brand>)` (case-insensitive), strip the redundant brand prefix/suffix from `name` — only when the remaining name is non-empty.
5. Clean common serving-unit punctuation (case-insensitive): `fl. oz.` → `fl oz`, `tbsp.` → `tbsp`, `tsp.` → `tsp`, `oz.` → `oz`, `g.` → `g`, `ml.` → `ml`.
6. Apply deterministic numeric rounding matching `AppContext.tsx`: `calories`/`sodiumMg` rounded to integers; `servingAmount`/`servingSize` rounded to 2 decimals; `proteinG`/`carbsG`/`fatG`/`satFatG`/`fiberG` rounded to 1 decimal.
7. Strictly validate calendar dates (reject impossible dates such as `2026-02-30` even though they match `YYYY-MM-DD`).

### Client / Muse-side responsibility

- **Lookup first:** Query `GET /custom-foods?q=...` (and recent `GET /foods`) for branded/repeat items before estimating nutrition from general knowledge.
- **Portion math:** Always submit **total** nutrients for the `servingAmount` eaten on `POST /foods` (never per-unit values when `servingAmount != 1`).
- **Multi-item utterances:** Split a single chat/voice message like *"two scrambled eggs and a slice of sourdough toast for breakfast"* into separate `POST /foods` calls with distinct, deterministic `Idempotency-Key`s.
- **Macros over empty Quick Adds:** Populate protein/carbs/fat/sat fat/sodium/fiber for real foods; set `isQuickAdd: true` only for intentional calorie-only quick adds.
- **Confirm totals:** After logging, call `GET /summary` (or compute from the returned totals) and confirm what was logged plus remaining daily calories and key nutrients.

---

## 5. Idempotency (`weight_idempotency`)

- `POST /foods` and `POST /custom-foods` require header `Idempotency-Key` matching `/^[A-Za-z0-9._:-]{8,128}$/` (missing or invalid → `400`).
- Document ID: `sha256("${principal.id}:${route}:${idempotencyKey}")` (isolates principals and routes).
- `requestHash`: SHA-256 over the canonical JSON (sorted keys) of the **normalized & canonicalized** payload so trivially equivalent retries (e.g., `"snack"` vs `"snacks"`, `"fl. oz."` vs `"fl oz"`) replay instead of returning `409`.
- Executed inside a **single atomic Firestore transaction** alongside the data write and `weight_audit_log` write.
- On replay: loads the **current** document inside the transaction and returns it with `Idempotency-Replayed: true` (falls back to stored `responseItem` snapshot if the document was deleted externally).
- Stored fields: `{ principalId, route, requestHash, collection, docId, responseItem, createdAt, expiresAt }`.
- TTL: **24 hours** (`expiresAt` native Firestore Timestamp configured with a Firestore TTL policy).

---

## 6. Audit Log (`weight_audit_log`)

- Separate Firestore collection (**denied to web clients** in `firestore.rules`).
- Written **atomically** in the same Firestore transaction as every actual mutation (no audit entry on `409`, `403`, `404`, or no-op `PATCH`).
- Retention: **1-year TTL** (`expiresAt = timestamp + 365 days`, configured with a Firestore TTL policy).
- Stored fields:
  - `timestamp` (ISO string)
  - `expiresAt` (Firestore Timestamp, `+365d` TTL)
  - `action`: `food.create` | `food.update` | `custom_food.create` | `custom_food.update`
  - `principalId`, `principal`, `uid`, `initials`
  - `collection` (`weight_food_entries` | `weight_custom_foods`)
  - `docId`
  - `idempotencyKeyHash` (on `POST` only; never store raw key)
  - `before` (`null` on create; snapshot on update)
  - `after` (resulting document snapshot)
  - `changedFields` (array of modified field names)

---

## 7. Rate Limiting & Abuse Controls (`weight_rate_limits`)

- **Container caps:** `maxInstances: 2`, `concurrency: 20`, `16 KiB` max request body.
- **Per-principal write limits** stored in `weight_rate_limits/{principalId}_{bucket}` (with Firestore TTL `expiresAt`):
  - **30 writes / minute** per principal
  - **200 writes / day** per principal
- **Read limit:** **60 reads / minute** per instance (in-memory sliding window).
- Exceeding a limit returns `429 Too Many Requests` with `Retry-After` header and `{ "error": "rate_limit_exceeded" }`.

---

## 8. Safety Defaults & `firestore.rules` / Index Prerequisites

- **No hard delete via API in Phase A.** Mistakes can be corrected via `PATCH /foods/:id` (or deleted directly in the Calora PWA at `https://www.tomweissinger.com/weight/`).
- **Bulk changes:** Confirm-before-write in Muse for bulk operations (more than 5 entries at once or backdated multi-day edits); single-meal food logs can happen immediately.
- **Shared-database allowlist:** Browser access remains restricted to the verified household email allowlist defined in [`firestore.rules`](../firestore.rules) (do not list personal email addresses in this public repository doc).
- **Prerequisites before deploying `museWeightApi`:**
  1. Explicitly deny browser client access (`allow read, write: if false;`) to `weight_audit_log`, `weight_idempotency`, and `weight_rate_limits` in `firestore.rules`.
  2. Allow an optional positive integer `version` (`1..1000000000`) in `isValidFoodEntry` and `isValidCustomFood` in `firestore.rules` (and preserve/increment `version` in `AppContext.tsx` when editing an existing entry that has `version`) so web-app edits to Muse-logged items never fail `hasOnlyAllowedFields`. Re-audit with `firebase-rules-auditor` (`>= 4/5` on `weight_*`) while preserving all `shopping_*` rules verbatim.
  3. Create Firestore composite indexes:
     - `weight_food_entries`: `(ownerId ASC, date ASC)`
     - `weight_exercise_entries`: `(ownerId ASC, date ASC)` (used by `GET /summary` for daily exercise bonus calories)

---

## 9. Deferred Scope — Phase B & Phase C

- **Phase B — Expanded Tracking (deferred until Phase A is proven live):**
  - Exercise logging (`weight_exercise_entries`, scope: `log_exercise`)
  - Daily weigh-ins (`weight_entries/{uid}_{YYYY-MM-DD}`, scope: `log_weight`, updating `weight_profiles.currentWeightLbs` and recalculated budget when not custom-overridden — matching `AppContext.logWeight`)
  - Water intake & Done Logging (`weight_daily_status/{uid}_{YYYY-MM-DD}`, scopes: `log_water`, `mark_done`)
  - Support for Calora Phase 2 multi-unit servings, Recipes, and Saved Meals
- **Phase C — Kathy's Access (deferred):**
  - Add a second principal record in `MUSE_WEIGHT_API_TOKENS` with Kathy's Firebase Auth `uid`, `initials`, `timezone`, and desired scopes. Supported natively by the `uid`-bound token schema with **zero code changes** and complete per-user data isolation (`ownerId === principal.uid`).

---

## 10. Implementation & Deployment Plan

> **Staging / single-DB strategy:** Calora shares the single `(default)` Firestore database in `shopping-list-c3ab2`. Smoke test live writes with clearly labeled throwaway entries on a test date and delete them in the Calora web app afterward.

1. **Phase 0 — Rules, Indexes & Client Compatibility (Pending):** Update `firestore.rules` (deny `weight_audit_log`, `weight_idempotency`, `weight_rate_limits`; allow optional positive int `version` on `weight_food_entries` and `weight_custom_foods`), preserve `version` on edits in `AppContext.tsx`, re-audit with `firebase-rules-auditor` (`>= 4/5` on `weight_*`, `shopping_*` preserved verbatim), deploy rules, and create `(ownerId ASC, date ASC)` composite indexes on `weight_food_entries` and `weight_exercise_entries`.
2. **Phase 1 — Provision Infrastructure (Pending):** Create keyless `muse-weight-writer` SA (`roles/datastore.user`, `roles/logging.logWriter`), create SHA-256 hashed `MUSE_WEIGHT_API_TOKENS` secret (Tom's Phase A scopes + Firebase Auth `uid`), grant secret-scoped `roles/secretmanager.secretAccessor` on `MUSE_WEIGHT_API_TOKENS` only, and enable Firestore TTL policies on `expiresAt` for `weight_idempotency`, `weight_rate_limits`, and `weight_audit_log`.
3. **Phase 2 — Deploy & Verify Live Contract (Pending):** Deploy `museWeightApi` and verify `401`/`403`/`405`/`404`, `GET /summary`, `GET /foods`, `POST /foods` (including idempotent replay & `409` payload mismatch), `PATCH /foods/:id` (no-op + stale `If-Match` `409`), custom food CRUD, `weight_audit_log` writes, rate limiting, and real-time appearance + editing inside `https://www.tomweissinger.com/weight/`.
4. **Phase 3 — Muse Integration (Pending):** Generate raw token locally, store in Muse's Secure Vault entry card, configure Muse's food-logging skill (lookup-first, portion math, multi-item splitting, post-log summary confirmation), and run end-to-end voice/chat tests.
