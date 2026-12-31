# Muse Skill Setup & Update Prompts (Calora Weight API)

Ready-to-paste prompts for setting up a new Muse skill against [`museWeightApi`](muse-weight-api.md) (Phase A + Phase B) or upgrading an existing Phase A Muse skill to Phase B, plus a safe verification checklist.

- **Status:** Current for `museWeightApi` Phase A + Phase B live on `MUSE_WEIGHT_API_TOKENS:2` (`museweightapi-00003-xax`)
- **Related:** [README](../README.md) | [Muse Weight API](muse-weight-api.md) | [Architecture](architecture.md) | [Apple Health iOS Shortcut](apple-health-ios-shortcut.md) | [Roadmap](roadmap.md)

---

## Prerequisites

- **Base URL:** `https://us-central1-shopping-list-c3ab2.cloudfunctions.net/museWeightApi`
- **Bearer token:** Stored **exclusively** inside Muse's Secure Vault entry card (never paste raw tokens in chat, never commit them to git).
- **Required scopes for full Phase A + Phase B access:**
  - Phase A: `read`, `log_food`, `edit_food`, `manage_custom_foods`
  - Phase B: `log_weight`, `log_exercise`, `log_water`, `mark_done`
- **Common API rules:**
  - Every request sends `Authorization: Bearer <TOKEN>`.
  - Every `POST`, `PUT`, and `PATCH` sends `Content-Type: application/json` (max body `16 KiB`).
  - All responses include `Cache-Control: no-store`.
  - Strict field allowlists reject unknown fields with `400 Bad Request`.
  - There are **no `DELETE` routes** (`405 Method Not Allowed`). Corrections use `PATCH`/`PUT`, or manual deletion inside the Calora PWA (`https://www.tomweissinger.com/weight/`).

---

## 1. Complete Setup Prompt (Phase A + Phase B)

Use this prompt when setting up a fresh Muse assistant or rebuilding the Calora skill from scratch:

````markdown
Please create (or replace) your Calora weight, nutrition, and fitness tracking skill using the live `museWeightApi` server.

### Connection & Security
- **Base URL:** `https://us-central1-shopping-list-c3ab2.cloudfunctions.net/museWeightApi`
- **Auth:** `Authorization: Bearer <TOKEN>` from Secure Vault (never echo, log, or commit the token).
- **Headers on writes:** `Content-Type: application/json` (max 16 KiB).
- **No deletes:** There are no `DELETE` routes (`405`). Unknown request fields return `400`.
- **Rate limits:** 30 writes/minute and 200 writes/day per token (`429` with `Retry-After`). Replays and true no-ops do not consume write quota.

### Phase A Endpoints (Daily Summary, Foods, Custom Foods)

1. **`GET /summary?date=YYYY-MM-DD`** (scope: `read`)
   - Returns daily budget (`dailyCalorieBudget`, `addExerciseBonus`, `exerciseCaloriesBurned`, `effectiveBudget`, `foodCalories`, `remainingCalories`), nutrient totals & targets, per-meal breakdown (`breakfast`, `lunch`, `dinner`, `snacks`), and `dailyStatus` (`isDoneLogging`, `waterOz`, `waterGoalOz`).

2. **`GET /foods`** (scope: `read`)
   - Query params: one of `date=YYYY-MM-DD`, `days=1..90` (default `1`), or `from=YYYY-MM-DD&to=YYYY-MM-DD` (max 90 days); optional `mealType` and `limit=1..500` (default `200`).
   - Returns `{ from, to, count, truncated, generatedAt, items }` sorted newest date first.

3. **`POST /foods`** (scope: `log_food`, requires `Idempotency-Key`)
   - Submit **TOTAL** nutrition for the `servingAmount` eaten (never per-unit values when `servingAmount != 1`).
   - Required fields: `date` (`YYYY-MM-DD`, `-730..+1` days), `mealType` (`breakfast` | `lunch` | `dinner` | `snacks`; accepts `"snack"`), `name` (`1..120` chars), `calories` (rounded int `0..10000`).
   - Optional fields: `brand` (`<=80`), `servingUnit` (`1..40`, default `"serving"`), `servingAmount` (`0.05..1000`, 2 decimals, default `1`), `proteinG`/`carbsG`/`fatG` (`0..1000`, 1 decimal), `satFatG`/`fiberG` (`0..500`, 1 decimal), `sodiumMg` (rounded int `0..50000`), `isQuickAdd` (boolean, default `false`).
   - Returns `201 { item }`, `200 { item, replayedDeleted }` with `Idempotency-Replayed: true`, or `409` on payload conflict.

4. **`PATCH /foods/:id`** (scope: `edit_food`, send `If-Match: <version>`)
   - At least one allowed field from `POST /foods`. Returns `200 { item }`, `404`, or `409 version_conflict`.

5. **`GET /custom-foods`** (scope: `read`)
   - Query params: optional `q` (`<=80`), `favoritesOnly` (`true` | `false`), `category` (`breakfast` | `protein` | `grains` | `produce` | `dairy` | `snacks` | `beverages` | `meals` | `other`), `limit=1..500`.

6. **`POST /custom-foods`** (scope: `manage_custom_foods`, requires `Idempotency-Key`)
   - Stores nutrition **PER `servingSize` of `servingUnit`**.
   - Required: `name` (`1..120`), `calories` (rounded int `0..10000`).
   - Optional: `brand`, `category` (default `"other"`), `servingSize` (`0.05..5000`, 2 decimals, default `1`), `servingUnit` (default `"serving"`), macros/sodium/fiber, `isFavorite` (boolean, default `false`).

7. **`PATCH /custom-foods/:id`** (scope: `manage_custom_foods`, send `If-Match: <version>`)
   - At least one allowed field from `POST /custom-foods`.

### Phase B Endpoints (Weight, Exercise, Water & Done Logging)

8. **`GET /weight`** (scope: `read`)
   - Query params: one of `date=YYYY-MM-DD`, `days=1..3650` (default `30`), or `from=YYYY-MM-DD&to=YYYY-MM-DD` (max `3650` days); optional `limit=1..500` (default `200`).
   - Returns `{ from, to, count, truncated, generatedAt, items }` sorted newest `date` first.
   - Keep queries narrow (e.g., `days=14` or `days=30`) unless explicitly asked for long-term history.

9. **`PUT /weight/:date`** (scope: `log_weight`, optional `If-Match`)
   - Upserts daily weigh-in for `:date` (`YYYY-MM-DD`, `-3650..+1` days). No `Idempotency-Key` needed (naturally idempotent; repeating the same values is a no-op).
   - Body: **exactly one** of `weightLbs` (`50..1000`, 1 decimal) OR `weightKg` (converted to `weightLbs`), plus optional `note` (`0..200` chars; omit on update to preserve an existing note).
   - Returns `201` (created) or `200` (updated/no-op) with `{ item, profileUpdated }`. When `:date` is the newest weigh-in, Calora updates `currentWeightLbs` and recalculates `dailyCalorieBudget` (unless custom-overridden).

10. **`GET /exercise`** (scope: `read`)
    - Query params: one of `date`, `days=1..90` (default `1`), or `from`+`to` (max 90 days); optional `category` (`cardio` | `strength` | `flexibility` | `sports` | `other`), `limit=1..500` (default `200`).

11. **`POST /exercise`** (scope: `log_exercise`, requires `Idempotency-Key`)
    - Required: `date` (`-730..+1` days), `name` (`1..100` chars), `durationMin` (rounded int `1..1440`), `caloriesBurned` (rounded int `0..10000`).
    - Optional: `category` (default `"cardio"`), `intensity` (`light` | `moderate` | `vigorous`, default `"moderate"`).

12. **`PATCH /exercise/:id`** (scope: `log_exercise`, send `If-Match: <version>`)
    - Allowed fields (at least one): `date`, `name`, `category`, `durationMin`, `caloriesBurned`, `intensity`.

13. **`PATCH /daily-status/:date`** (scopes: `log_water` and/or `mark_done`, optional `If-Match`)
    - Upserts daily status for `:date` (`-730..+1` days).
    - Allowed fields (at least one):
      - `isDoneLogging` (boolean — requires `mark_done`)
      - `waterDeltaOz` (rounded int `-500..500` — atomic add/subtract clamped `0..500`, requires `log_water`)
      - `waterOz` (int `0..500` — absolute set, requires `log_water`; mutually exclusive with `waterDeltaOz`)
      - `waterGoalOz` (int `8..300` — requires `log_water`)
    - Prefer `waterDeltaOz` for requests like "add 16 oz of water" so concurrent PWA taps are never overwritten.

### Behavioral Rules
- **Fresh UUIDv4 `Idempotency-Key` per item attempt (never content-derived):** Reuse a key *only* when retrying that exact failed attempt. Logging the same coffee twice must create two entries.
- **Always send `If-Match` on `PATCH`:** Never `PATCH` blind; pass `version` from the most recent read and report `409 version_conflict` diffs before retrying.
- **Handle replay flags explicitly:** If `Idempotency-Replayed: true` and `replayedDeleted: true`, explain that the entry was deleted and ask before re-logging with a fresh UUID. If `replayedDeleted: false` and the returned item differs from what you sent, call out the difference.
- **Explicit local dates:** Always compute "today" in the user's current local timezone and pass explicit `date`/`from`/`to` params (essential while traveling). Be careful with after-midnight snacks vs. late dinner.
- **Lookup first & query narrowly:** Check `GET /custom-foods?q=...` (and single-day `GET /foods`) for branded or repeat foods before estimating nutrition. Avoid pulling 90 days by default.
- **Multi-item splitting & portion math:** Split multi-item utterances into separate `POST /foods` calls with distinct UUIDs, submit **total** macros for `servingAmount`, and use `isQuickAdd: true` only for intentional calorie-only quick adds.
- **Ask when ambiguous:** Log clear/repeat items immediately, but ask before writing if portions, calories burned, or nutrition estimates are materially ambiguous, or before bulk multi-day writes.
- **Confirm totals:** After logging food or exercise, call `GET /summary?date=YYYY-MM-DD` and confirm what was logged plus remaining calories and key nutrients (including exercise bonus).
- **No health data in `MEMORY.md`:** Confirm logs in chat only — never persist meals, macros, workouts, or weights in long-term memory.

To verify access without writing test data, please call `GET /summary`, `GET /weight?days=7`, and `GET /exercise?days=7` and confirm the skill is saved.
````

---

## 2. Incremental Phase B Upgrade Prompt

Use this shorter prompt when a Muse assistant already has the Phase A skill configured and only needs the Phase B additions:

````markdown
Please update your Calora weight/food-tracking skill — **Muse Weight API Phase B** is now live on the exact same Base URL (`https://us-central1-shopping-list-c3ab2.cloudfunctions.net/museWeightApi`) and the **exact same Bearer token** already in Secure Vault (no token change needed; your token now has the 4 new scopes: `log_weight`, `log_exercise`, `log_water`, `mark_done`).

### New Phase B Endpoints
All responses use `Cache-Control: no-store`, strict field allowlists (unknown fields return `400`), no `DELETE` routes (`405`), and the same `version` / `If-Match` / rate-limit rules as Phase A.

1. **`GET /weight`** (scope: `read`)
   - Query params: one of `date=YYYY-MM-DD`, `days=1..3650` (default `30`), or `from=YYYY-MM-DD&to=YYYY-MM-DD` (max `3650` days), plus optional `limit=1..500` (default `200`).
   - Returns `{ from, to, count, truncated, generatedAt, items }` sorted newest `date` first.
   - Keep queries narrow (e.g., `days=14` or `days=30`) unless explicitly asked for long-term weight history.

2. **`PUT /weight/:date`** (scope: `log_weight`, optional `If-Match`)
   - Upserts daily weigh-in for `:date` (`YYYY-MM-DD`, allowed `-3650` days back to `+1` day forward). No `Idempotency-Key` header needed (naturally idempotent; re-sending the same values is a no-op).
   - Body: **exactly one** of `weightLbs` (`50..1000`, rounded to 1 decimal) OR `weightKg` (converted to `weightLbs`), plus optional `note` (`0..200` chars; omit on update to preserve an existing note).
   - Returns `201` (created) or `200` (updated/no-op) with `{ item, profileUpdated }`. When `:date` is the latest weigh-in, Calora automatically updates the profile's current weight and recalculated calorie budget (unless custom-overridden).

3. **`GET /exercise`** (scope: `read`)
   - Query params: one of `date`, `days=1..90` (default `1`), or `from`+`to` (max `90` days), optional `category` (`cardio` | `strength` | `flexibility` | `sports` | `other`), optional `limit=1..500` (default `200`).

4. **`POST /exercise`** (scope: `log_exercise`, requires `Idempotency-Key`)
   - Generate a fresh UUID per workout attempt and reuse it *only* when retrying that same attempt.
   - Body: required `date` (`-730..+1` days), `name` (`1..100` chars), `durationMin` (rounded int `1..1440`), `caloriesBurned` (rounded int `0..10000`); optional `category` (default `"cardio"`), `intensity` (`light` | `moderate` | `vigorous`, default `"moderate"`).
   - Returns `201`, or `200` (`Idempotency-Replayed: true`, `replayedDeleted: true | false`) on replay, or `409` on conflict.

5. **`PATCH /exercise/:id`** (scope: `log_exercise`, send `If-Match` from last read)
   - Allowed fields (at least one): `date`, `name`, `category`, `durationMin`, `caloriesBurned`, `intensity`. Never PATCH blind.

6. **`PATCH /daily-status/:date`** (scopes: `log_water` and/or `mark_done`, optional `If-Match`)
   - Upserts daily water and Done Logging status for `:date` (`-730..+1` days).
   - Allowed fields (at least one):
     - `isDoneLogging` (boolean — requires `mark_done`)
     - `waterDeltaOz` (rounded int `-500..500` — atomic relative add/subtract clamped `0..500`, requires `log_water`)
     - `waterOz` (int `0..500` — absolute set, requires `log_water`; mutually exclusive with `waterDeltaOz`)
     - `waterGoalOz` (int `8..300` — optional, requires `log_water`)
   - Prefer `waterDeltaOz` for requests like "add 16 oz of water" so concurrent PWA logs aren't overwritten.

### Skill Rules to Apply
- Always compute "today" in the user's current local timezone and pass explicit `YYYY-MM-DD` dates.
- After logging exercise, call `GET /summary?date=YYYY-MM-DD` and confirm the logged workout plus updated remaining calorie budget (including exercise bonus).
- Ask before logging if calories burned or details are materially ambiguous, or before bulk multi-day writes (there is no `DELETE` endpoint).
- Never save weigh-ins, workouts, meals, or other health data into `MEMORY.md`.

To verify the new scopes are active, please run a quick read check with `GET /weight?days=7` and `GET /exercise?days=7` (no test writes needed yet) and confirm you updated the skill.
````

---

## 3. Verification Checklist

- [ ] **Read-only checks (safe, zero side effects):**
  - `GET /summary?date=<today>` returns `200 OK` with `budget`, `nutrients`, `meals`, and `dailyStatus`.
  - `GET /weight?days=7` returns `200 OK` with `{ from, to, count, truncated, generatedAt, items }`.
  - `GET /exercise?days=7` returns `200 OK` with `{ from, to, count, truncated, generatedAt, items }`.
- [ ] **Optional write smoke test:** Log a clearly labeled throwaway food or workout entry via Muse on today's date, confirm it appears immediately in `https://www.tomweissinger.com/weight/` (via Firestore `onSnapshot`), then delete it directly in the Calora PWA.
- [ ] **Quick `403` check (if using least-privilege tokens):** Confirm read-only tokens (such as a dedicated Apple Health Shortcut token) still receive `403 Forbidden` on write routes.
