# Muse Weight & Food Tracker Write API & Scoped Tokens

Design document for adding authenticated read/write food-logging access (`GET /summary`, `GET /foods`, `POST /foods`, `PATCH /foods/:id`, `GET /custom-foods`, `POST /custom-foods`, `PATCH /custom-foods/:id`) so Muse can record foods eaten via chat/voice, using per-person `uid`-bound scoped bearer tokens, optimistic concurrency, idempotency, rate limiting, and atomic audit logging.

- **Status:** Complete & live (2026-12-30) — Phase A (2026-12-29) and Phase B (`museweightapi-00003-xax` live on `MUSE_WEIGHT_API_TOKENS:2`, ruleset `21d929ab-d1a1-4b29-927c-fabdbb9c4122`, all 3 composite indexes `READY`, PR #9 & PR #10 merged) complete; Phase C deferred
- **Related:** [README](../README.md) | [Architecture](architecture.md) | [Muse Skill Prompt](muse-skill-prompt.md) | [Apple Health iOS Shortcut](apple-health-ios-shortcut.md) | [Roadmap](roadmap.md) | [Firestore Data Blueprint](../firebase-blueprint.json) | [Firestore Security Rules](../firestore.rules)
- **Scope decision:** Build and prove Phase A food logging + the `uid`-bound scoped token model with Tom's Muse first. Revisit Phase B (exercise, weigh-ins, water/done logging) and Phase C (Kathy's isolated account) only after Phase A is proven live.

---

## 1. Architecture & Isolation

- **Dedicated Cloud Function v2 (`museWeightApi`):** Completely separate from `museShoppingApi` in project `shopping-list-c3ab2`
  - Region: `us-central1`
  - Runtime: Node.js 22
  - Memory / CPU / Scaling: `256Mi`, `1` CPU, `maxInstances: 2`, `concurrency: 20`
  - Access: `--allow-unauthenticated` (`invoker: "public"`), `cors: false` (server-to-server; auth enforced in code via Bearer token)
  - Base URL: `https://us-central1-shopping-list-c3ab2.cloudfunctions.net/museWeightApi` (Cloud Run URI: `https://museweightapi-z2wvep5xea-uc.a.run.app`, revision `museweightapi-00001-xis`)
  - *Memory note:* `256Mi` with the Firebase Admin SDK and in-memory sorting of up to 90 days of entries is expected to fit comfortably, but cold-start latency and peak RSS must be monitored in Phase 2 smoke tests (bump to `512Mi` if needed).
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
- `timezone` (IANA time zone) is used only as the default calendar date (`YYYY-MM-DD`) when a read request omits `date`, and for write date-bound validation (`+1 day` / `-2 years`).

### Secret Loading, Caching & Fail-Closed Validation

- **Binding strategy:** Bind `MUSE_WEIGHT_API_TOKENS` as a **Secret Manager environment variable** pinned to an explicit version (`--set-secrets=MUSE_WEIGHT_API_TOKENS=MUSE_WEIGHT_API_TOKENS:<version>`, matching `museShoppingApi`'s `serviceConfig.secretEnvironmentVariables`), **not** fetched per request. The JSON array is parsed and validated once at cold start — zero per-request Secret Manager quota or cost under flood.
- **Implied revocation latency:** Adding a new secret version alone does **not** affect running instances. Revocation or rotation takes effect only after redeploying `museWeightApi` pointing to the new secret version and verifying a `401` with the revoked token.
- **Fail-closed startup validation:** If `MUSE_WEIGHT_API_TOKENS` fails any check below, refuse **all** requests with `500 Internal Server Error` `{ "error": "server_misconfigured" }` and log only a structural error code (never secret contents or hashes):
  1. Valid JSON representing a non-empty array of plain objects.
  2. Required non-empty strings: `id` (unique across array), `principal`, `initials`, `uid` (`1..128` chars), `label`.
  3. `sha256`: lowercase 64-character hex string (`/^[0-9a-f]{64}$/`), unique across array (prevents `crypto.timingSafeEqual` throwing on length mismatch).
  4. `scopes`: non-empty array of unique strings, every entry inside the active Phase A allowlist (`read`, `log_food`, `edit_food`, `manage_custom_foods`) — unknown scopes fail closed.
  5. `timezone`: valid IANA time zone verified via `Intl.DateTimeFormat(undefined, { timeZone })`.
  6. `active`: strict boolean.

### Scopes & Auth Rules

- **Phase A valid scopes:** `read`, `log_food`, `edit_food`, `manage_custom_foods`.
  - Tom's Phase A token receives all four Phase A scopes.
- **Reserved Phase B scopes (rejected by Phase A loader until Phase B ships):** `log_weight`, `log_exercise`, `log_water`, `mark_done`.
- **Constant-time lookup:** Hash the presented `Authorization: Bearer <token>` with SHA-256 and compare against **all** active records using `crypto.timingSafeEqual` (no early exit on mismatch).
- **Auth errors:**
  - Missing, non-`Bearer`, invalid, or inactive token → `401 Unauthorized` `{ "error": "unauthorized" }`
  - Valid token lacking required scope(s) → `403 Forbidden` `{ "error": "forbidden", "requiredScopes": [...] }` (lists only the missing scope(s))
- **Independent revocation & rotation:** To revoke or rotate one principal, set `"active": false` or replace only that entry's `sha256` in a new secret version and redeploy `museWeightApi` with the new version number — other principals are unaffected.
- **Server-stamped identity:** `ownerId` is always derived from `principal.uid`, and `source` is always stamped `"muse"` on creates (never accepted from the request body). Every audit entry records `principalId`, `principal`, `uid`, and `initials`.

---

## 3. Phase A — HTTP API Contract

- **All responses** include `Cache-Control: no-store`.
- **Body guards (`POST`, `PATCH`):**
  - Require `Content-Type: application/json` (`415` otherwise).
  - Max body size: **`16 KiB`** (`413` otherwise).
  - **Reject unknown fields** (`400 Bad Request`) to prevent arbitrary Firestore field injection or spoofing `ownerId`, `source`, `version`, `createdAt`, or `updatedAt`.
- **App Schema Parity (verified 2026-12-29 against `src/types.ts`, `src/context/AppContext.tsx`, `src/components/AddFoodModal.tsx`, `src/components/MealSection.tsx`, `src/utils/calculations.ts`, `firebase-blueprint.json`, & `firestore.rules`):**
  - **Native Firestore `Timestamp`s:** Calora stores `createdAt` and `updatedAt` as native Firestore `Timestamp`s (enforced by `firestore.rules`), **not** ISO strings. The API writes native `Timestamp`s to Firestore and serializes them to ISO 8601 strings in JSON responses.
  - **Nutrition totals vs. per-serving semantics:**
    - `weight_food_entries` stores **total** nutrition for the logged `servingAmount` (for example, 2 large eggs stores `servingAmount: 2, calories: 144`, **not** `72`).
    - `weight_custom_foods` stores nutrition **per `servingSize` of `servingUnit`**.
  - **Accept-and-round numeric handling & post-rounding validation:**
    - Reject non-finite (`NaN`, `Infinity`) or non-numeric values (and reject negative inputs before rounding).
    - **Accept-and-round** `calories` and `sodiumMg` via `Math.round(...)` so estimated nutrition values like `143.6` work smoothly without failing validation.
    - Round `servingAmount` and `servingSize` to 2 decimal places (`Math.round(v * 100) / 100`).
    - Round `proteinG`, `carbsG`, `fatG`, `satFatG`, and `fiberG` to 1 decimal place (`Math.round(v * 10) / 10`).
    - Validate **all** numeric bounds (`calories`: `0..10000`, `sodiumMg`: `0..50000`, `servingAmount`: `0.05..1000`, `servingSize`: `0.05..5000`, `proteinG`/`carbsG`/`fatG`: `0..1000`, `satFatG`/`fiberG`: `0..500`) **after** rounding (e.g., `servingAmount: 0.051` rounds to `0.05` and passes; `1000.004` rounds to `1000` and passes; `0.04` fails `400`).
  - **Optimistic concurrency (`version`):** Positive integer incremented on **every** write (API and web app). Reads backfill missing `version` as `1`. Web-app edits in `AppContext.tsx` (`updateFoodEntry`, `updateCustomFood`) MUST initialize `version: 1` on new creates and **increment `version` by `1`** on every edit (setting `version: 2` when editing an unversioned legacy doc, matching the backfilled `1` that readers see). Without web-side incrementing, `If-Match` would not protect against Muse overwriting a manual edit.
  - **Provenance (`source`):** Optional immutable field `source: "web" | "muse"` on `weight_food_entries` and `weight_custom_foods`. `museWeightApi` always stamps `"muse"` on `POST`; the PWA stamps `"web"` on new creates (legacy docs without `source` remain valid and display as web/legacy). Full `principalId`/`initials` provenance lives in `weight_audit_log`.
  - **Write date bounds:** On `POST /foods` and `PATCH /foods/:id`, reject valid calendar dates that are **more than 1 calendar day in the future** or **more than 2 years (730 days) in the past** relative to today in `principal.timezone` (`400 Bad Request` `{ "error": "date_out_of_range" }`). The `+1 day` allowance covers International Date Line travel while catching year typos (e.g., `2025`/`2027`).

### `GET /summary` (scope: `read`)

Returns a single-day snapshot so Muse can answer *"how many calories/protein do I have left?"* and confirm daily totals right after logging.

- **Query parameters:** `date` optional `YYYY-MM-DD` (defaults to today in `principal.timezone`). Invalid date or unknown params → `400 Bad Request`.
- **No silent capping:** Reads **all** `weight_food_entries` and `weight_exercise_entries` matching `ownerId == principal.uid && date == date` with **no `.limit()`** so daily sums are never silently truncated.
- **Profile read & exact defaults:** Reads `weight_profiles/{principal.uid}` (`hasSavedProfile: snap.exists`). When `hasSavedProfile` is `false`, OR when an individual field on a saved profile is missing/malformed (logging a warning rather than crashing), falls back to the exact `DEFAULT_PROFILE` values from `src/types.ts`:
  - `dailyCalorieBudget: 1758`
  - `addExerciseBonus: true`
  - `proteinGoalG: 71`
  - `satFatLimitG: 12`
  - `sodiumLimitMg: 2000`
  - `fiberGoalG: 28`
  - `carbsPct: 40`
  - `fatPct: 30`
  - `proteinPct: 30`
  - `dailyWaterGoalOz: 64`
- **Budget & meal-target parity (shared golden-fixture tests vs. `src/utils/calculations.ts`):**
  - `effectiveBudget = dailyCalorieBudget + (addExerciseBonus ? exerciseCaloriesBurned : 0)`
  - `remainingCalories = effectiveBudget - foodCalories`
  - Suggested per-meal shares match `calculateMealSuggestions`: `breakfast: 0.20`, `lunch: 0.30`, `dinner: 0.35`, `snacks: 0.15` (`satFatG` and `fiberG` floored at `Math.max(1, Math.round(...))`).
- **Daily status read:** Reads `weight_daily_status/{principal.uid}_{date}`; defaults cleanly to `{ isDoneLogging: false, waterOz: 0, waterGoalOz: profile.dailyWaterGoalOz }` if absent.

Returns `200 OK`:
- `date`, `generatedAt` (ISO string), `hasSavedProfile` (boolean)
- `budget`: `{ dailyCalorieBudget, addExerciseBonus, exerciseCaloriesBurned, effectiveBudget, foodCalories, remainingCalories }`
- `nutrients`: `{ totals: { proteinG, carbsG, fatG, satFatG, sodiumMg, fiberG }, targets: { proteinGoalG, satFatLimitG, sodiumLimitMg, fiberGoalG, carbsPct, fatPct, proteinPct } }`
- `meals`: breakdown keyed by `breakfast`, `lunch`, `dinner`, `snacks` (`count`, `calories`, `proteinG`, `carbsG`, `fatG`, `satFatG`, `sodiumMg`, `fiberG`, `suggested`)
- `dailyStatus`: `{ isDoneLogging, waterOz, waterGoalOz }`

### `GET /foods` (scope: `read`)

Supports one mutually exclusive date filter (invalid combinations or unknown params return `400 Bad Request`):
- `date`: single `YYYY-MM-DD`
- `days`: integer `1..90` (default `1`, ending today in `principal.timezone`)
- `from` and `to`: inclusive `YYYY-MM-DD` range (max **90-day** span, `from <= to`)

Additional optional filters:
- `mealType`: `breakfast` | `lunch` | `dinner` | `snacks`
- `limit`: integer `1..500` (default `200`)

Deterministic scan, sorting & truncation:
- Queries `weight_food_entries` strictly scoped to `where('ownerId', '==', principal.uid)` plus date bounds (requires composite index `(ownerId ASC, date ASC)`), fetching up to a hard scan cap of **`MAX_SCAN = 2000`** documents (never applies Firestore `.limit(limit)` before sorting, which would cut arbitrary entries within a day).
- Filters `mealType` in memory if requested.
- Normalizes `createdAt` and `updatedAt` to ISO 8601 strings; backfills `version: 1` when missing.
- Sorts deterministically by `date` descending, meal order (`breakfast`, `lunch`, `dinner`, `snacks`), `createdAt` ascending, then `name` ascending.
- Slices the sorted list to `limit` and sets `"truncated": true` if either the scan cap (`2000`) was hit or matching entries exceeded `limit` (otherwise `false`).

Returns `200 OK` `{ "from": "<YYYY-MM-DD>", "to": "<YYYY-MM-DD>", "count": <number>, "truncated": <boolean>, "generatedAt": "<ISO string>", "items": [...] }` with authoritative `id: doc.id`.

### `POST /foods` (scope: `log_food`, requires `Idempotency-Key`)

Allowed body fields (matching `WeightFoodEntry`):

| Field | Required | Type / Post-Rounding Limit | Default |
| :--- | :---: | :--- | :--- |
| `date` | Yes | valid calendar `YYYY-MM-DD` (`-730d` to `+1d` vs. `principal.timezone`) | — |
| `mealType` | Yes | enum: `breakfast` \| `lunch` \| `dinner` \| `snacks` (accepts `"snack"` alias) | — |
| `name` | Yes | string, trimmed `1..120` chars | — |
| `brand` | No | string, `<=80` chars | `""` |
| `servingUnit` | No | string, trimmed `1..40` chars | `"serving"` |
| `servingAmount` | No | number, rounded 2 decimals, `0.05..1000` | `1` |
| `calories` | Yes | number, non-negative, rounded to integer, `0..10000` (total for `servingAmount`) | — |
| `proteinG` | No | number, rounded 1 decimal, `0..1000` | `0` |
| `carbsG` | No | number, rounded 1 decimal, `0..1000` | `0` |
| `fatG` | No | number, rounded 1 decimal, `0..1000` | `0` |
| `satFatG` | No | number, rounded 1 decimal, `0..500` | `0` |
| `sodiumMg` | No | number, non-negative, rounded to integer, `0..50000` | `0` |
| `fiberG` | No | number, rounded 1 decimal, `0..500` | `0` |
| `isQuickAdd` | No | boolean | `false` |

Server initializes:
- `id`: server-generated Firestore auto-ID (`db.collection("weight_food_entries").doc()`, never caller-supplied; preserved on idempotent replays)
- `ownerId: principal.uid`
- `source: "muse"`
- `version: 1`
- `createdAt`, `updatedAt`: native Firestore `Timestamp` (serialized as ISO 8601 strings in the response)

Responses:
- `201 Created` `{ "item": { ... } }` on first creation
- `200 OK` with header `Idempotency-Replayed: true` and:
  - `{ "item": <live item>, "replayedDeleted": false }` when the document still exists (note: if the item was later edited via `PATCH` or the PWA, the live edited item is returned)
  - `{ "item": <stored snapshot>, "replayedDeleted": true }` when the document was deleted externally — **explicitly tells Muse the entry no longer exists so it never falsely confirms "logged"**
- `409 Conflict` `{ "error": "idempotency_key_conflict" }` if the same non-expired `Idempotency-Key` is reused with a different canonical normalized payload

### `PATCH /foods/:id` (scope: `edit_food`, optional `If-Match`)

- `:id` must match `/^[A-Za-z0-9_-]{1,128}$/` (`400` otherwise).
- Ownership check inside transaction: if doc does not exist **or** `doc.ownerId !== principal.uid`, return `404 Not Found` `{ "error": "not_found" }` (never leak another user's document existence).
- Optional header `If-Match: <version>` (accepts integer or quoted integer, e.g., `3` or `"3"`; malformed → `400 invalid_if_match`).
  - If present and unequal to the item's current `version` (treating missing `version` as `1`) inside the transaction, writes **nothing** (no audit entry, no durable rate-limit write) and returns `409 Conflict` `{ "error": "version_conflict", "currentVersion": <n> }`.
- At least one allowed field is required (`400` otherwise).
- Allowed fields: `date`, `mealType`, `name`, `brand`, `servingUnit`, `servingAmount`, `calories`, `proteinG`, `carbsG`, `fatG`, `satFatG`, `sodiumMg`, `fiberG`, `isQuickAdd`. (`source` and `ownerId` are immutable.)
- **No-op detection:** If normalized updates produce zero effective field changes, return `200 OK` with the unchanged item without bumping `version`, writing an audit entry, or consuming durable write rate-limit quota.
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

Scan & truncation:
- Fetches `ownerId == principal.uid` up to a hard scan cap of **`MAX_CUSTOM_FOODS_SCAN = 2000`**.
- Filters in memory by `q`, `favoritesOnly`, and `category`; sorts by `isFavorite` descending then `name` ascending; slices to `limit`.
- Sets `"truncated": true` if either the scan cap (`2000`) was hit or filtered results exceeded `limit`.

Returns `200 OK` `{ "count": <number>, "truncated": <boolean>, "generatedAt": "<ISO string>", "items": [...] }` scoped strictly to `principal.uid`.

### `POST /custom-foods` (scope: `manage_custom_foods`, requires `Idempotency-Key`)

Allowed body fields (matching `WeightCustomFood`, storing nutrition **per `servingSize` of `servingUnit`**):

| Field | Required | Type / Post-Rounding Limit | Default |
| :--- | :---: | :--- | :--- |
| `name` | Yes | string, trimmed `1..120` chars | — |
| `brand` | No | string, `<=80` chars | `""` |
| `category` | No | enum: `breakfast` \| `protein` \| `grains` \| `produce` \| `dairy` \| `snacks` \| `beverages` \| `meals` \| `other` | `"other"` |
| `servingSize` | No | number, rounded 2 decimals, `0.05..5000` | `1` |
| `servingUnit` | No | string, trimmed `1..40` chars | `"serving"` |
| `calories` | Yes | number, non-negative, rounded to integer, `0..10000` | — |
| `proteinG` | No | number, rounded 1 decimal, `0..1000` | `0` |
| `carbsG` | No | number, rounded 1 decimal, `0..1000` | `0` |
| `fatG` | No | number, rounded 1 decimal, `0..1000` | `0` |
| `satFatG` | No | number, rounded 1 decimal, `0..500` | `0` |
| `sodiumMg` | No | number, non-negative, rounded to integer, `0..50000` | `0` |
| `fiberG` | No | number, rounded 1 decimal, `0..500` | `0` |
| `isFavorite` | No | boolean | `false` |

Server initializes `id`, `ownerId: principal.uid`, `source: "muse"`, `version: 1`, and native Firestore `Timestamp`s for `createdAt`/`updatedAt`. Idempotency, `replayedDeleted`, and response codes (`201`, `200` + `Idempotency-Replayed: true`, `409`) match `POST /foods`.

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
3. **Brand strip before capitalization:** If `brand` is non-empty and `name` starts with `<brand> ` (case-insensitive) or ends with ` (<brand>)` (case-insensitive), strip the redundant brand prefix/suffix from `name` — only when the remaining name is non-empty (test with a brand that is also a prefix of a different food name).
4. **Safe leading capitalization:** Uppercase the first character of `name` only when it matches `/^[a-z](?![A-Z])/` (so `"oatmeal"` → `"Oatmeal"`, while mixed-case names like `"eBay"` or `"iPhone"` are preserved unchanged).
5. Clean common serving-unit punctuation (case-insensitive): `fl. oz.` → `fl oz`, `tbsp.` → `tbsp`, `tsp.` → `tsp`, `oz.` → `oz`, `g.` → `g`, `ml.` → `ml`.
6. **Accept-and-round + post-rounding validation:** Reject non-finite/negative values first, round `calories`/`sodiumMg` to integers, `servingAmount`/`servingSize` to 2 decimals, and `proteinG`/`carbsG`/`fatG`/`satFatG`/`fiberG` to 1 decimal, then validate all numeric bounds against the rounded values.
7. Strictly validate calendar dates (reject impossible dates such as `2026-02-30` even though they match `YYYY-MM-DD`) and enforce write bounds (`-730d` to `+1d` relative to `principal.timezone`).

### Client / Muse-side responsibilities (Phase 3 skill)

- **Fresh UUID `Idempotency-Key` per item attempt (never content-derived):** Generate a fresh UUIDv4 per item on its first attempt, hold it in task state, and reuse it **only** when retrying that exact attempt (e.g., lost response or retrying a failed item in a multi-item batch). **Never** derive keys from food name/date/meal alone — logging the same coffee twice in one day must create two entries, not replay the first.
- **Always send `If-Match` on `PATCH`:** Never `PATCH` blind; always pass the `version` from the most recent read and surface `409 version_conflict` diffs to Tom before retrying.
- **Handle replay edge cases explicitly:** On `Idempotency-Replayed: true`:
  - If `replayedDeleted: true`, tell Tom the entry was deleted and ask before re-logging with a fresh UUID.
  - If `replayedDeleted: false` and the returned live item differs from the submitted payload (edited via `PATCH` or PWA in the meantime), point out the difference clearly.
- **Always pass explicit local dates:** Because `principal.timezone` is fixed (`America/New_York`), compute "today" from Tom's current local timezone (essential while traveling, e.g., Tokyo Feb 27–Mar 8, 2027) and pass `date`/`from`/`to` explicitly on every read and write. Infer `mealType` from local time, exercising care around after-midnight snacks vs. late dinner.
- **Lookup first & query narrowly:** Query `GET /custom-foods?q=...` (and single-date `GET /foods`) rather than pulling 90 days by default or inventing nutrition estimates for repeat/branded items.
- **Portion math & multi-item splitting:** Always submit **total** nutrients for `servingAmount` on `POST /foods`; split multi-item utterances into separate `POST /foods` calls with distinct UUID keys; populate macros for real foods (`isQuickAdd: true` only for intentional calorie-only quick adds).
- **Estimation confidence:** Log immediately for custom/repeat foods and clear portions. **Ask before writing** when portion size or calories are materially ambiguous (restaurant dishes, *"some pasta"*), since there is no `DELETE` route and mistakes require manual cleanup in the PWA.
- **No meal or health data in Muse memory:** Confirm logged items and remaining daily totals in chat only — never persist meals, macros, or body weights to `MEMORY.md`.

---

## 5. Idempotency (`weight_idempotency`)

- `POST /foods` and `POST /custom-foods` require header `Idempotency-Key` matching `/^[A-Za-z0-9._:-]{8,128}$/` (missing or invalid → `400`).
- **Key generation contract:** Clients generate a fresh UUIDv4 per distinct item submission and reuse it only on retries of that exact attempt (never content-derived).
- Document ID: `sha256("${principal.id}:${route}:${idempotencyKey}")` (isolates principals and routes).
- `requestHash`: SHA-256 over the canonical JSON (sorted keys) of the **normalized & canonicalized** payload so trivially equivalent retries (e.g., `"snack"` vs `"snacks"`, `"fl. oz."` vs `"fl oz"`) replay instead of returning `409`.
- Executed inside a **single atomic Firestore transaction** alongside the data write, rate-limit bucket update, and `weight_audit_log` write.
- **Code-enforced 24-hour replay window:** Firestore TTL deletion lags behind `expiresAt`, so inside the transaction the handler **explicitly checks `now < record.expiresAt`**. An expired-but-not-yet-purged idempotency record is treated as expired (overwritten with a fresh creation and new `expiresAt`).
- On active replay:
  - Compares `requestHash`; mismatch → `409 Conflict` `{ "error": "idempotency_key_conflict" }`.
  - Match → loads the **current** document inside the transaction. If it exists, returns `200 OK` with `Idempotency-Replayed: true`, `replayedDeleted: false`, and the live item. If deleted externally, returns `200 OK` with `Idempotency-Replayed: true`, `replayedDeleted: true`, and the stored `responseItem` snapshot.
- Stored fields: `{ principalId, route, requestHash, collection, docId, responseItem, createdAt, expiresAt }`.
- TTL: **24 hours** (`expiresAt` native Firestore `Timestamp`, configured with a Firestore TTL policy; snapshot is retained only for this 24-hour replay window).

---

## 6. Audit Log (`weight_audit_log`)

- Separate Firestore collection (**denied to web clients** in `firestore.rules`).
- Written **atomically** in the same Firestore transaction as every actual mutation (no audit entry on `409`, `403`, `404`, or no-op `PATCH`).
- Retention: **1-year TTL** (`expiresAt = timestamp + 365 days`, native Firestore `Timestamp` configured with a Firestore TTL policy).
- **Compact diff snapshots:** On `update` actions, `before` and `after` contain **only the changed fields** (rather than duplicating a full year of untouched food history); on `create`, `before` is `null` and `after` holds the created item snapshot.
- Stored fields:
  - `timestamp` (native Firestore `Timestamp`, consistent with all `weight_*` collections)
  - `expiresAt` (native Firestore `Timestamp`, `+365d` TTL)
  - `action`: `food.create` | `food.update` | `custom_food.create` | `custom_food.update`
  - `principalId`, `principal`, `uid`, `initials`
  - `collection` (`weight_food_entries` | `weight_custom_foods`)
  - `docId`
  - `idempotencyKeyHash` (on `POST` only; never store raw key)
  - `before` (`null` on create; changed-fields map on update)
  - `after` (full snapshot on create; changed-fields map on update)
  - `changedFields` (array of modified field names)

---

## 7. Rate Limiting & Abuse Controls (`weight_rate_limits`)

- **Container caps:** `maxInstances: 2`, `concurrency: 20`, `16 KiB` max request body.
- **Transactional per-principal durable write limits:**
  - Minute bucket: `weight_rate_limits/{principalId}_m_{utcEpochMin}` (**30 writes / minute**; `expiresAt = bucketEnd + 5m`)
  - Day bucket: `weight_rate_limits/{principalId}_d_{utcDate}` (**200 writes / day** in UTC; `expiresAt = bucketEnd + 24h`)
  - Both counters are read and incremented **inside the same Firestore transaction** as the data write, `weight_idempotency` write, and `weight_audit_log` write.
  - *Contention trade-off:* Because the bucket docs serialize concurrent writes from a single principal, multi-item bursts may incur Firestore SDK transaction retries — acceptable for personal-scale usage (~2–10 items per meal).
- **Cheap in-memory per-instance caps (reset on cold start; up to `2x` across `maxInstances: 2`):**
  - **Pre-auth total requests:** `120 requests / min / instance`
  - **Authenticated reads:** `60 reads / min / instance`
  - **Authenticated write errors** (`400`/`403`/`404`/`409`/`413`/`415`): `60 errors / min / instance`

### Exact Quota Accounting Matrix

| Outcome | Durable write quota (`30/m`, `200/d`) | In-memory instance caps |
| :--- | :---: | :---: |
| `201` create / `200` actual `PATCH` | Consumes 1 | Counts toward pre-auth cap |
| `200` idempotent replay | Does **not** consume | Counts toward pre-auth cap |
| `200` no-op `PATCH` | Does **not** consume | Counts toward pre-auth cap |
| `400`/`403`/`404`/`409`/`413`/`415` | Does **not** consume (no write amplification) | Counts toward pre-auth + write-error cap |
| Unauthenticated `401` | Does **not** consume | Counts toward pre-auth cap |
| `GET` reads | Does **not** consume | Counts toward pre-auth + read cap |

- Exceeding any limit returns `429 Too Many Requests` with header `Retry-After: <integer seconds >= 1>` (seconds remaining until the violated window resets) and `{ "error": "rate_limit_exceeded" }`.
- *Accepted availability trade-off:* A public URL with `maxInstances: 2` means an aggressive unauthenticated flood can still saturate container concurrency briefly while Muse tries to log a meal — same known trade-off accepted for `museShoppingApi`.

---

## 8. Safety Defaults & `firestore.rules` / Index Prerequisites

- **No hard delete via API in Phase A.** Mistakes can be corrected via `PATCH /foods/:id` (or deleted directly in the Calora PWA at `https://www.tomweissinger.com/weight/`).
- **Bulk changes:** Confirm-before-write in Muse for bulk operations (more than 5 entries at once or backdated multi-day edits) and for ambiguous nutrition estimates.
- **Shared-database allowlist:** Browser access remains restricted to the verified household email allowlist defined in [`firestore.rules`](../firestore.rules) (do not list personal email addresses in this public repository doc).
- **Prerequisites before deploying `museWeightApi` (Phase 0 PR):**
  1. Explicitly deny browser client access (`allow read, write: if false;`) to `weight_audit_log`, `weight_idempotency`, and `weight_rate_limits` in `firestore.rules`.
  2. Allow optional positive integer `version` (`1..1000000000`) and optional immutable `source` (`'web'` | `'muse'`) in `isValidFoodEntry` and `isValidCustomFood` in `firestore.rules`, keeping `areImmutableFieldsUnchanged(['ownerId', 'createdAt', 'source'])` (when `source` already exists).
  3. Update `AppContext.tsx`: initialize `version: 1` and `source: 'web'` on web creates (`addFoodEntry`, `createCustomFood`), and **increment `version` by `1`** on every web edit (`updateFoodEntry`, `updateCustomFood`) — setting `version: 2` when editing an unversioned doc — so `If-Match` protects against Muse overwriting manual edits.
  4. Re-audit `firestore.rules` with `firebase-rules-auditor` (`>= 4/5` on `weight_*`) while preserving all `shopping_*` rules verbatim.
  5. Create Firestore composite indexes:
     - `weight_food_entries`: `(ownerId ASC, date ASC)` — required for `GET /foods` range queries with ordering.
     - `weight_exercise_entries`: `(ownerId ASC, date ASC)` — equality+equality queries in `GET /summary` may not strictly require it, though creating it is harmless and prepares for Phase B exercise range queries.

---

## 9. Phase B — Expanded Tracking (Implemented 2026-12-30)

Phase B is complete and live on `museWeightApi` revision `museweightapi-00003-xax` pinned to **`MUSE_WEIGHT_API_TOKENS:2`** (with ruleset `21d929ab-d1a1-4b29-927c-fabdbb9c4122` audited `4/5` independently on `weight_*`, `shopping_*` preserved verbatim, all 3 composite indexes `READY`, and PR #9 & PR #10 merged). See [Muse Skill Prompt](muse-skill-prompt.md) for copy-paste prompts to configure or upgrade Muse.

### Phase B Scopes

- `log_weight` — `PUT /weight/:date`
- `log_exercise` — `POST /exercise`, `PATCH /exercise/:id`
- `log_water` — `PATCH /daily-status/:date` (`waterOz`, `waterDeltaOz`, `waterGoalOz`)
- `mark_done` — `PATCH /daily-status/:date` (`isDoneLogging`)
- Read routes (`GET /weight`, `GET /exercise`) require `read`.

### Phase B Endpoints

| Method & Path | Scope | Rules & Behavior |
| --- | --- | --- |
| `GET /weight` | `read` | Supports `date` \| `days` (`1..3650`, default `30`) \| `from`+`to` (max `3650` days), `limit` (`1..500`, default `200`). Queries `weight_entries` (`(ownerId ASC, date ASC)` index, scan cap `2000`), sorts `date` descending before slicing, returns `{ from, to, count, truncated, generatedAt, items }`. |
| `PUT /weight/:date` | `log_weight` | Upserts `weight_entries/{uid}_{date}` within `-3650..+1` days relative to `principal.timezone` (10-year Apple Health backfill). Body accepts `note` (`0..200` chars, optional; omitted preserves existing note on update) and **exactly one** of `weightLbs` or `weightKg` (converted via `/ 0.45359237`, rounded to 1 decimal, post-rounding bound `50..1000` lbs). Optional `If-Match` (`409 currentVersion: 0` if missing). True no-ops return `200` without bumping `version`, writing an audit entry, or consuming quota. When the profile exists and no newer weigh-in exists (`date` is latest), transactionally updates `weight_profiles.currentWeightLbs` and recalculates `dailyCalorieBudget` unless `customBudgetOverride === true` (returns `profileUpdated: true \| false`). Audit actions: `weight.create` / `weight.update`. |
| `GET /exercise` | `read` | Supports `date` \| `days` (`1..90`, default `1`) \| `from`+`to` (max `90` days), optional `category` (`cardio` \| `strength` \| `flexibility` \| `sports` \| `other`), `limit` (`1..500`, default `200`). Scan cap `2000`; sorts `date` DESC, `createdAt` ASC, `name` ASC. |
| `POST /exercise` | `log_exercise` | Requires `Idempotency-Key`. Required: `date` (`-730..+1` days), `name` (`1..100` chars, safe capitalization), `durationMin` (accept-and-round int `1..1440`), `caloriesBurned` (accept-and-round int `0..10000`). Defaults: `category: "cardio"`, `intensity: "moderate"`. Audit action: `exercise.create`. |
| `PATCH /exercise/:id` | `log_exercise` | Optional `If-Match`, strict owner check (`404` on missing/cross-user), no-op detection. Audit action: `exercise.update`. |
| `PATCH /daily-status/:date` | `log_water` / `mark_done` | Upserts `weight_daily_status/{uid}_{date}` within `-730..+1` days. Up-front probe requires at least one of `log_water` or `mark_done`, then checks exact per-field scopes. Allowed fields: `isDoneLogging` (bool), `waterOz` (int `0..500`), `waterDeltaOz` (rounded int `-500..500`, mutually exclusive with `waterOz`, clamped `0..500` atomically inside transaction), `waterGoalOz` (int `8..300`, defaults to profile goal or `64` on create). Optional `If-Match`, no-op detection. Audit actions: `daily_status.create` / `daily_status.update`. |

*All unsupported methods (including `DELETE`) return `405 Method Not Allowed` with an accurate `Allow` header.*

### Enabling Phase B Scopes (`MUSE_WEIGHT_API_TOKENS` v2)

Keep your existing raw token unchanged (so Muse and your existing calorie Shortcut keep working with zero edits) by reusing its SHA-256 hash and adding the 4 Phase B scopes:

```bash
# In Cloud Shell (never commit tokens.json or print raw tokens)
# Build tokens-v2.json with your existing entry's id/principal/label/uid/initials/timezone/sha256
# plus scopes:
#   ["read","log_food","edit_food","manage_custom_foods","log_weight","log_exercise","log_water","mark_done"]

gcloud secrets versions add MUSE_WEIGHT_API_TOKENS \
  --project="shopping-list-c3ab2" \
  --data-file=/tmp/tokens-v2.json \
  --quiet

CLOUDSDK_CORE_INTERACTIVE_UX_STYLE=OFF gcloud functions deploy museWeightApi \
  --gen2 \
  --project="shopping-list-c3ab2" \
  --region="us-central1" \
  --set-secrets="MUSE_WEIGHT_API_TOKENS=MUSE_WEIGHT_API_TOKENS:2" \
  --quiet

rm -f /tmp/tokens-v2.json
```

### Deferred Scope — Phase C (Kathy's Access)

- **Phase C — Kathy's Access (deferred):**
  - Add a second principal record in `MUSE_WEIGHT_API_TOKENS` with Kathy's Firebase Auth `uid`, `initials`, `timezone`, and desired scopes. Zero **API** code changes are needed, and data is strictly isolated by `ownerId === principal.uid`.
  - Operational prerequisites for Kathy's account: a Firebase Auth account in `shopping-list-c3ab2`, an allowlist entry in `firestore.rules` (already present), and saving her Plan in Calora to create `weight_profiles/{kathyUid}` (otherwise `GET /summary` falls back to `DEFAULT_PROFILE` targets).

---

## 10. Implementation, Test Plan & Deployment Roadmap

> **Staging / single-DB strategy:** Calora shares the single `(default)` Firestore database in `shopping-list-c3ab2`. Smoke test live writes with clearly labeled throwaway entries on **today's** date and delete them in the Calora web app afterward.

1. **Phase 0 — Rules, Indexes & Client Compatibility (Done 2026-12-29):** Updated `firestore.rules` (audited 4/5 independently on `weight_*`, `shopping_*` preserved verbatim) and released to `cloud.firestore/(default)` (`ruleset 3c9cf5b0-6d8c-4cab-ba11-aa4dce41c4fc`); created `READY` `(ownerId ASC, date ASC)` composite indexes on `weight_food_entries` and `weight_exercise_entries`; updated `AppContext.tsx` to stamp `version: 1, source: 'web'` and increment `version` transactionally on edits (PR #5 merged & deployed live to AWS).
2. **Phase 1 — Provision Infrastructure (Done 2026-12-29):** Keyless `muse-weight-writer` SA (`roles/datastore.user`, `roles/logging.logWriter`), SHA-256 hashed `MUSE_WEIGHT_API_TOKENS` secret version `1` enabled, secret-scoped `roles/secretmanager.secretAccessor` bound on `MUSE_WEIGHT_API_TOKENS` only, and `ACTIVE` Firestore TTL policies on `expiresAt` for `weight_idempotency`, `weight_rate_limits`, and `weight_audit_log`.
3. **Phase 2 — Build, Test, Deploy & Verify Live Contract (Done 2026-12-29):** Implemented `functions/` (`museWeightApi`), passed 19/19 tests (including concurrent `POST`/`PATCH`, `replayedDeleted`, rate limits, fail-closed secrets, DST dates, and cross-runtime `GET /summary` parity vs. `src/utils/calculations.ts`), deployed revision `museweightapi-00001-xis` (`ACTIVE`, `256Mi`, `1` CPU, `maxInstances: 2`, `concurrency: 20`), and verified `401 {"error":"unauthorized"}` with `cache-control: no-store` (confirming `MUSE_WEIGHT_API_TOKENS:1` passed cold-start validation).
4. **Phase 3 — Muse Integration (Done 2026-12-29):** Token stored in Muse's Secure Vault entry card, Muse's food-logging skill wired with Section 4's rules and the live Base URL, web client PR #5 merged & live on AWS, and end-to-end voice/chat food logging verified.

### Phase 2 Test Plan Checklist

*All 11 scenarios below are covered by `npm --prefix functions test` (19/19 passing).*

- [x] **Concurrent identical `POST`:** Same `Idempotency-Key` + payload in parallel → exactly one `201 Created`, one `200 OK` (`Idempotency-Replayed: true`, `replayedDeleted: false`).
- [x] **Concurrent `PATCH`:** Same `If-Match` in parallel → exactly one `200 OK`, one `409 version_conflict`.
- [x] **Replay after external delete:** Delete the created doc directly, replay original `POST` → `200 OK`, `Idempotency-Replayed: true`, `replayedDeleted: true`.
- [x] **Expired idempotency record:** Record with `expiresAt < now` still present before TTL purge → treated as expired, creates a new entry.
- [x] **Web-app version bump race:** Log food via Muse (`version: 1`), edit in Calora PWA (`version: 2`), retry Muse `PATCH` with `If-Match: 1` → `409 version_conflict` (`currentVersion: 2`).
- [x] **Fail-closed secret validation:** Malformed JSON, empty array, duplicate `id`, duplicate `sha256`, non-64-char hex, unknown/Phase-B scope, invalid IANA timezone, missing `uid` → all requests return `500` with no secret leaked in logs.
- [x] **Date handling:** Default-date resolution across DST transitions and at `00:30` local time; impossible calendar dates (`2026-02-30`) rejected; write date bounds (`> +1d`, `> 730d` ago) return `400 date_out_of_range`.
- [x] **Rate-limit boundaries:** 30th vs. 31st write in a UTC minute (`429`, sane `Retry-After >= 1`), plus verification that replays, no-op `PATCH`es, and errors do not consume durable write quota while in-memory caps trigger properly.
- [x] **`GET /summary` golden-fixture parity:** Shared JSON fixtures exercised against both `src/utils/calculations.ts` and `museWeightApi` (saved profile, missing profile defaults, malformed profile field fallback, `>200` entries in one day summed accurately).
- [x] **`GET /foods` & `GET /custom-foods` truncation:** Deterministic sorting before `limit` slicing, accurate `truncated: true | false`, and scan-cap behavior.
- [x] **Normalization & rounding:** Accept-and-round integers (`143.6` → `144`), post-rounding bounds (`servingAmount: 0.051` → `0.05` passes, `0.04` fails), negative/non-finite rejection, brand-strip before safe capitalization (overlapping brand prefix test + `"eBay"` / `"iPhone"` preserved).

---

## 11. Operator Runbook (`gcloud`, `openssl` & Verification Commands)

> **Token auth note:** If running `gcloud` inside Antigravity Remote under injected token auth, append `--billing-project="${PROJECT_ID}"` to project-scoped `firestore`, `firebase`, `secrets`, `functions`, and `iam` commands.

### Shared Shell Variables

```bash
PROJECT_ID="shopping-list-c3ab2"
REGION="us-central1"
SA_NAME="muse-weight-writer"
SA_EMAIL="${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
SECRET_NAME="MUSE_WEIGHT_API_TOKENS"
FUNCTION_NAME="museWeightApi"
```

### Phase 0 — Composite Indexes & Rules Release

> **Do not run `security-rules release` until the Phase 0 PR updates and audits `firestore.rules` (preserving `shopping_*` verbatim).**

```bash
# 1. Create composite indexes (safe to run ahead of code deploy)
CLOUDSDK_CORE_INTERACTIVE_UX_STYLE=OFF gcloud firestore indexes composite create \
  --project="${PROJECT_ID}" \
  --database="(default)" \
  --collection-group="weight_food_entries" \
  --query-scope=collection \
  --field-config=field-path=ownerId,order=ascending \
  --field-config=field-path=date,order=ascending \
  --quiet

CLOUDSDK_CORE_INTERACTIVE_UX_STYLE=OFF gcloud firestore indexes composite create \
  --project="${PROJECT_ID}" \
  --database="(default)" \
  --collection-group="weight_exercise_entries" \
  --query-scope=collection \
  --field-config=field-path=ownerId,order=ascending \
  --field-config=field-path=date,order=ascending \
  --quiet

# 2. Confirm indexes are building/ready
gcloud firestore indexes composite list \
  --project="${PROJECT_ID}" \
  --database="(default)" \
  --limit=50 \
  --quiet

# 3. Inspect active ruleset before releasing updated Phase 0 firestore.rules
gcloud alpha firebase security-rules get "cloud.firestore/(default)" \
  --project="${PROJECT_ID}" \
  --quiet

# 4. Release Phase 0 firestore.rules (ONLY after auditor scores >= 4/5 on weight_*)
CLOUDSDK_CORE_INTERACTIVE_UX_STYLE=OFF gcloud alpha firebase security-rules release "cloud.firestore/(default)" \
  --source=firestore.rules \
  --project="${PROJECT_ID}" \
  --quiet
```

### Phase 1 — Service Account, Least-Privilege IAM, Secret & TTLs

1. Look up Tom's Firebase Auth UID in [Firebase Auth Users](https://console.firebase.google.com/project/shopping-list-c3ab2/authentication/users?utm_source=antigravity) (do **not** commit the UID to git).

```bash
# 1. Create dedicated keyless runtime service account
CLOUDSDK_CORE_INTERACTIVE_UX_STYLE=OFF gcloud iam service-accounts create "${SA_NAME}" \
  --project="${PROJECT_ID}" \
  --display-name="Muse Weight API Writer" \
  --description="Keyless runtime service account for museWeightApi" \
  --quiet

# 2. Grant minimal project IAM roles (NEVER Editor/Owner/Firebase Admin; NEVER create SA keys)
gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/datastore.user" \
  --condition=None \
  --quiet

gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/logging.logWriter" \
  --condition=None \
  --quiet

# 3. Generate a 256-bit token locally, hash with SHA-256, and create Secret Manager secret
# Save RAW_TOKEN directly into Muse's Secure Vault entry card before unsetting it!
TOM_UID="<PASTE_TOM_FIREBASE_AUTH_UID>"
RAW_TOKEN="$(openssl rand -hex 32)"
TOKEN_SHA256="$(printf '%s' "${RAW_TOKEN}" | openssl dgst -sha256 -r | awk '{print $1}')"
echo "Save this token to Muse's Secure Vault ONLY (never paste in chat): ${RAW_TOKEN}"

jq -n \
  --arg uid "${TOM_UID}" \
  --arg sha "${TOKEN_SHA256}" \
  '[{
    id: "tom-muse-weight-2026-12",
    principal: "tom",
    label: "Tom'\''s Muse (Calora)",
    uid: $uid,
    initials: "TW",
    timezone: "America/New_York",
    sha256: $sha,
    scopes: ["read", "log_food", "edit_food", "manage_custom_foods"],
    active: true
  }]' \
  | gcloud secrets create "${SECRET_NAME}" \
      --project="${PROJECT_ID}" \
      --replication-policy="automatic" \
      --data-file=- \
      --quiet

unset RAW_TOKEN TOKEN_SHA256 TOM_UID

# 4. Grant secret-scoped accessor ONLY on MUSE_WEIGHT_API_TOKENS (never project-wide)
gcloud secrets add-iam-policy-binding "${SECRET_NAME}" \
  --project="${PROJECT_ID}" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/secretmanager.secretAccessor" \
  --condition=None \
  --quiet

# 5. Enable Firestore TTL policies on expiresAt for internal API collections
for COLL in weight_idempotency weight_rate_limits weight_audit_log; do
  CLOUDSDK_CORE_INTERACTIVE_UX_STYLE=OFF gcloud firestore fields ttls update expiresAt \
    --project="${PROJECT_ID}" \
    --database="(default)" \
    --collection-group="${COLL}" \
    --enable-ttl \
    --quiet
done

gcloud firestore fields ttls list \
  --project="${PROJECT_ID}" \
  --database="(default)" \
  --limit=50 \
  --quiet
```

### Phase 2 — Deploy `museWeightApi` & Smoke Test

*(Run once the `functions/` source directory is implemented in Phase 2.)*

```bash
# Deploy pinning explicit secret version (matching museShoppingApi)
CLOUDSDK_CORE_INTERACTIVE_UX_STYLE=OFF gcloud functions deploy "${FUNCTION_NAME}" \
  --gen2 \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --runtime=nodejs22 \
  --entry-point="${FUNCTION_NAME}" \
  --source=./functions \
  --trigger-http \
  --allow-unauthenticated \
  --service-account="${SA_EMAIL}" \
  --memory=256Mi \
  --cpu=1 \
  --max-instances=2 \
  --concurrency=20 \
  --set-secrets="MUSE_WEIGHT_API_TOKENS=${SECRET_NAME}:1" \
  --quiet

# Inspect deployed URI and config
gcloud functions describe "${FUNCTION_NAME}" \
  --v2 \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --format="json(name,environment,serviceConfig.runtime,serviceConfig.availableMemory,serviceConfig.maxInstanceCount,serviceConfig.maxInstanceRequestConcurrency,serviceConfig.serviceAccountEmail,serviceConfig.secretEnvironmentVariables,serviceConfig.uri)" \
  --quiet
```

Smoke tests (using a throwaway entry on today's date, then delete in Calora PWA):

```bash
API_URL="$(gcloud functions describe "${FUNCTION_NAME}" --v2 --project="${PROJECT_ID}" --region="${REGION}" --format="value(serviceConfig.uri)" --quiet)"

# Expect 401 without token
curl -i "${API_URL}/summary"

# Expect 405 on DELETE
curl -i -X DELETE -H "Authorization: Bearer ${TEST_TOKEN}" "${API_URL}/foods/test123"

# Expect 200 daily summary
curl -sS -H "Authorization: Bearer ${TEST_TOKEN}" "${API_URL}/summary?date=$(date +%F)" | jq

# Expect 201 create, then 200 + Idempotency-Replayed: true on replay
IDEMP_KEY="$(uuidgen)"
TODAY="$(date +%F)"
curl -i -X POST "${API_URL}/foods" \
  -H "Authorization: Bearer ${TEST_TOKEN}" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: ${IDEMP_KEY}" \
  -d "{\"date\":\"${TODAY}\",\"mealType\":\"snacks\",\"name\":\"Smoke Test Apple\",\"servingUnit\":\"medium\",\"servingAmount\":1,\"calories\":95,\"carbsG\":25,\"fiberG\":4.4}"

curl -i -X POST "${API_URL}/foods" \
  -H "Authorization: Bearer ${TEST_TOKEN}" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: ${IDEMP_KEY}" \
  -d "{\"date\":\"${TODAY}\",\"mealType\":\"snacks\",\"name\":\"Smoke Test Apple\",\"servingUnit\":\"medium\",\"servingAmount\":1,\"calories\":95,\"carbsG\":25,\"fiberG\":4.4}"
```

### Token Rotation & Revocation Runbook

```bash
# 1. Add a new version of MUSE_WEIGHT_API_TOKENS (updated JSON file outside git, e.g., mode 600)
gcloud secrets versions add "${SECRET_NAME}" \
  --project="${PROJECT_ID}" \
  --data-file=/path/to/tokens.json \
  --quiet

# 2. Check the new version number (e.g., 2)
gcloud secrets versions list "${SECRET_NAME}" \
  --project="${PROJECT_ID}" \
  --limit=10 \
  --quiet

# 3. Redeploy pinning the new version so running instances pick up the change
NEW_VERSION="2"
CLOUDSDK_CORE_INTERACTIVE_UX_STYLE=OFF gcloud functions deploy "${FUNCTION_NAME}" \
  --gen2 \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --set-secrets="MUSE_WEIGHT_API_TOKENS=${SECRET_NAME}:${NEW_VERSION}" \
  --quiet

# 4. Revocation is complete ONLY after confirming the revoked token returns 401
curl -i -H "Authorization: Bearer ${REVOKED_TOKEN}" "${API_URL}/summary"
```
