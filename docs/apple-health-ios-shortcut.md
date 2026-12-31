# Calora → Apple Health Sync (iOS Shortcuts)

Step-by-step guide for automatically syncing yesterday's completed calorie total from Calora into Apple Health (`Dietary Energy`) using an iOS Personal Automation — with no third-party sync app required.

- **Status:** Live & verified on iPhone (2026-12-29)
- **Related:** [README](../README.md) | [Architecture](architecture.md) | [Muse Weight API](muse-weight-api.md) | [Roadmap](roadmap.md)

---

## 1. Why iOS Shortcuts?

Progressive Web Apps (PWAs) on iOS cannot read from or write to Apple HealthKit directly. Instead, this Shortcut calls the live [`museWeightApi`](muse-weight-api.md) endpoint (`GET /summary?date=YYYY-MM-DD`) once each morning and writes yesterday's completed `budget.foodCalories` directly to Apple Health.

- **Why yesterday at 8:00 AM?** Yesterday's food log is finished, so Apple Health gets one clean final total instead of partial mid-day snapshots.
- **Duplicate protection:** A small marker file (`Shortcuts/calora-last-synced.txt` in iCloud Drive) stores the last synced `YYYY-MM-DD` date. If the Shortcut runs multiple times in one day (manually or via retry), it stops immediately after the first successful sync and never double-logs calories.

---

## 2. Prerequisites

1. **API Endpoint:**
   ```text
   https://us-central1-shopping-list-c3ab2.cloudfunctions.net/museWeightApi/summary
   ```
2. **Bearer Token (with `read` scope):**
   - Store the raw token **only inside the iOS Shortcut header** (never commit it to git or share it in screenshots/chat).
   - *Optional hardening:* You can mint a separate token entry in `MUSE_WEIGHT_API_TOKENS` with `"scopes": ["read"]` only (no write scopes) so the iOS device holds least-privilege read access, following the [token rotation runbook](muse-weight-api.md#token-rotation--revocation-runbook).
3. **Apple Health Permission:**
   - Open iOS **Settings → Health → Data Access & Devices → Shortcuts** (or wait for the first test run prompt) and enable **Write** access for **Dietary Energy** (plus any optional nutrients you choose to add in Section 6).

---

## 3. Exact Shortcut Recipe (`Sync Calora To Apple Health`)

Open the iOS **Shortcuts** app, tap **`+`**, name the shortcut **`Sync Calora To Apple Health`**, and add these **10 actions** in order:

1. **Date**
   - Set to **`Current Date`**.
2. **Adjust Date**
   - Set to **`Subtract` `1` `day` from `Date`**.
   - *(Outputs `Adjusted Date` — yesterday.)*
3. **Format Date**
   - Input: **`Adjusted Date`** *(tap the date pill to make sure it points to `Adjusted Date`, not `Date`)*
   - Date Format: **`Custom`**
   - Format String: **`yyyy-MM-dd`** *(exact casing: lowercase `yyyy`, uppercase `MM`, lowercase `dd`)*
   - Locale: **`Default`**
   - *(Outputs `Formatted Date`.)*
4. **Get File from Folder**
   - Folder: **`Shortcuts`**
   - Path: **`calora-last-synced.txt`**
   - Tap **`>`** to expand options and set **Error If Not Found**: **`OFF`**.
5. **If** *(guard against duplicate syncs)*
   - Tap the **`File`** pill and change its **Type** from `Date` (or default) to **`Text`**.
   - Condition: **`File` `is` `Formatted Date`**.
   - Inside this `If` block, add:
     - **Stop This Shortcut**
   - *(Delete the `Otherwise` branch if iOS inserts one.)*
6. **End If**
7. **Get Contents of URL**
   - URL:
     ```text
     https://us-central1-shopping-list-c3ab2.cloudfunctions.net/museWeightApi/summary?date=[Formatted Date]
     ```
     *(Replace `[Formatted Date]` by inserting the `Formatted Date` magic variable right after `date=`.)*
   - Tap **`>`** to expand options:
     - Method: **`GET`**
     - Headers → **Add new header**:
       - Key: **`Authorization`**
       - Value: **`Bearer <YOUR_TOKEN>`** *(include a single space after `Bearer`)*
8. **Get Dictionary Value**
   - Mode: **`Value`**
   - Key: **`budget.foodCalories`** *(Shortcuts supports dot-path lookups directly)*
   - Dictionary: **`Contents of URL`**
9. **If** *(skip empty days)*
   - Tap the **`Dictionary Value`** pill and change its **Type** to **`Number`**.
   - Condition: **`Dictionary Value` `is greater than` `0`**.
   - Inside this `If` block, add these two actions:
     1. **Log Health Sample**
        - Type: **`Dietary Energy`**
        - Value: **`Dictionary Value`**
        - Unit: **`kcal`**
        - Date: **`Adjusted Date`** *(so the sample lands on yesterday's date in Apple Health, not today)*
     2. **Save File**
        - Input: **`Formatted Date`**
        - Destination: **`Shortcuts`**
        - Tap **`>`** to expand options:
          - **Ask Where to Save**: **`OFF`**
          - Subpath: **`calora-last-synced.txt`** *(double-check spelling matches Action 4 exactly!)*
          - **Overwrite If File Exists**: **`ON`**
   - *(Delete the `Otherwise` branch if iOS inserts one.)*
10. **End If**

---

## 4. Daily Schedule (Personal Automation)

To run the Shortcut automatically every morning:

1. Open **Shortcuts → Automation → `+`**.
2. Choose **Time of Day**.
3. Set Time to **`8:00 AM`**, Repeat **`Daily`**, and select **Run Immediately** *(turn off **Notify When Run** if you prefer silent runs)*.
4. Tap **Next**, search for and select **`Sync Calora To Apple Health`**.
5. Tap **Done**.

---

## 5. Troubleshooting & iOS Shortcuts Gotchas

| Symptom | Cause | Fix |
| --- | --- | --- |
| `Could not evaluate the key path 'budget.foodCalories' — no value was found for dictionary key 'budget'` | HTTP `401` (missing, typo'd, or revoked `Authorization: Bearer <token>` header), returning `{"error":"unauthorized"}` instead of a summary object. | Expand Action 7 (`>`) and verify Method is `GET`, Header key is `Authorization`, and value is `Bearer <token>` with no extra quotes or trailing spaces. Check API logs via Cloud Logging (see [Architecture → Deployment & Operations](architecture.md#5-deployment--operations-matrix)). |
| `If Dictionary Value` doesn't offer **`is greater than`** | Shortcuts treats the dictionary value pill as `Text` by default. | Tap the **`Dictionary Value`** pill inside Action 9, set **Type → `Number`**, then pick **`is greater than`** `0`. |
| `If File` only shows date conditions (`is before`, `is after`, etc.) | Shortcuts auto-types `calora-last-synced.txt` contents as a `Date`. | Tap the **`File`** pill inside Action 5, set **Type → `Text`**, then compare **`File` `is` `Formatted Date`**. |
| Running the Shortcut twice in a row logs calories twice | Filename typo mismatch between Action 4 (`Get File from Folder`) and Action 9b (`Save File`), e.g., `colora-last-synced.txt` vs `calora-last-synced.txt`. | Verify both actions use the exact subpath `calora-last-synced.txt` inside the `Shortcuts` folder. Also confirm **Overwrite If File Exists** is `ON` and **Ask Where to Save** is `OFF`. |
| Yesterday shows `0` kcal in Calora or nothing logs | Intentional guard: if `budget.foodCalories` is `0`, Action 9 skips logging and does **not** update `calora-last-synced.txt`, so it can retry later after you finish logging yesterday's food. | Log the missing food in Calora or Muse, then re-run the Shortcut manually. |
| Want to **force a re-sync** for yesterday | `calora-last-synced.txt` already contains yesterday's `YYYY-MM-DD`. | Open the iOS **Files** app → **iCloud Drive → Shortcuts** → delete `calora-last-synced.txt`. Delete the existing sample for that date in **Apple Health → Nutrition → Dietary Energy → Show All Data** first if you want to avoid double-counting, then re-run the Shortcut. |

---

## 6. Optional Extensions & Future Phase B Reverse Sync

### Additional Nutrients (Already Supported Today)

`GET /summary` already returns all daily nutrient totals, so you can duplicate Action 8 + `Log Health Sample` inside Action 9's `If` block if you want full macros in Apple Health:

| JSON key path | Apple Health Sample Type | Unit |
| --- | --- | --- |
| `nutrients.proteinG` | Protein | `g` |
| `nutrients.carbsG` | Carbohydrates | `g` |
| `nutrients.fatG` | Total Fat | `g` |
| `nutrients.satFatG` | Saturated Fat | `g` |
| `nutrients.fiberG` | Dietary Fiber | `g` |
| `nutrients.sodiumMg` | Sodium | `mg` |

### Reverse Sync: Apple Health → Calora (Muse API Phase B)

With [Muse API Phase B](muse-weight-api.md#9-phase-b--expanded-tracking-implemented-2026-12-30) live (once your token includes `log_weight` and `log_exercise` in `MUSE_WEIGHT_API_TOKENS`), use the two Shortcuts below to pull smart-scale weigh-ins and Apple Watch workouts from Apple Health into Calora.

---

## 7. Reverse Sync Recipes: Apple Health → Calora

### Prerequisites

1. Token in `MUSE_WEIGHT_API_TOKENS` with scopes `log_weight` (for Weight) and `log_exercise` (for Workouts). Keep raw tokens exclusively inside each Shortcut's `Authorization` header.
2. Apple Health **Read** access for Shortcuts (**Settings → Health → Data Access & Devices → Shortcuts → Weight** and **Workouts**).

### 7A. Weight Sync (`Sync Apple Health Weight To Calora`)

Uses `PUT /weight/<yyyy-MM-dd>` (idempotent upsert per calendar day; accepts up to **3,650 days / ~10 years** of past history and only updates your profile's `currentWeightLbs` + budget if the date is your newest weigh-in).

1. **Find Health Samples**
   - Type: **`Weight`**
   - Filter: **Start Date** is in the last **`7` `days`** *(for a one-time historical backfill, temporarily widen this to the last `3650` `days` or choose a specific Start Date, run once, then change it back to `7` `days`)*
   - Unit: **`lb`** *(or `kg` and send `weightKg` below)*
   - Sort by: **Start Date** → **Oldest First** *(so if multiple weigh-ins exist on one day, the latest reading wins — or use **Latest First** and guard with a per-date variable)*
2. **Repeat with Each** (`Health Samples`)
   1. **Format Date** → `Repeat Item`'s **Start Date** | Date Format: `Custom` | Format String: **`yyyy-MM-dd`** *(outputs `Formatted Date`)*
   2. **Get Contents of URL**
      - URL: `https://us-central1-shopping-list-c3ab2.cloudfunctions.net/museWeightApi/weight/[Formatted Date]`
      - Method: **`PUT`**
      - Headers:
        - `Authorization`: **`Bearer <YOUR_TOKEN>`**
        - `Content-Type`: **`application/json`**
      - Request Body: **`JSON`**
        - `weightLbs` (**Number**): **`Repeat Item`** *(Value in `lb`; or use key `weightKg` if Health unit is `kg`)*
        - `note` (**Text**, optional): **`Apple Health`**
3. **End Repeat**

*Schedule:* **Shortcuts → Automation → `+` → Time of Day** (`8:05 AM`, **Daily**, **Run Immediately**) → **Run Shortcut** (`Sync Apple Health Weight To Calora`). Because `PUT /weight/:date` is a no-op when the weight and note match what's already stored, re-running over the last 7 days will not bump `version`, write duplicate entries, or consume daily write quota.

*Rate-limit note for large backfills:* Write limits are **30 writes/minute** and **200 writes/day** per token. If backfilling more than 200 historical weigh-in days, backfill in chunks (for example, 6 months at a time across a couple of days).

### 7B. Apple Watch Workouts Sync (`Sync Apple Health Workouts To Calora`)

Uses `POST /exercise` with a deterministic `Idempotency-Key` per workout (re-running the Shortcut over the last 2 days safely replays already-synced workouts without creating duplicates).

1. **Find Health Samples / Find Workouts**
   - Type: **`Workouts`** (or filter **Start Date** is in the last **`2` `days`**)
   - Sort by: **Start Date** → **Oldest First**
2. **Repeat with Each** (`Workouts`)
   1. **Format Date** → `Repeat Item`'s **Start Date** | Custom Format: **`yyyy-MM-dd`** *(outputs `Workout Date`)*
   2. **Format Date** → `Repeat Item`'s **Start Date** | Custom Format: **`yyyyMMddHHmmss`** *(outputs `Key Stamp` — unique per workout start time)*
   3. **Text** → `ah-workout-[Key Stamp]` *(outputs `Idempotency Key`)*
   4. **Get Contents of URL**
      - URL: `https://us-central1-shopping-list-c3ab2.cloudfunctions.net/museWeightApi/exercise`
      - Method: **`POST`**
      - Headers:
        - `Authorization`: **`Bearer <YOUR_TOKEN>`**
        - `Content-Type`: **`application/json`**
        - `Idempotency-Key`: **`[Idempotency Key]`**
      - Request Body: **`JSON`**
        - `date` (**Text**): **`[Workout Date]`**
        - `name` (**Text**): **`Repeat Item`'s Name / Workout Type**
        - `category` (**Text**): **`cardio`** *(allowed: `cardio`, `strength`, `flexibility`, `sports`, `other`)*
        - `durationMin` (**Number**): **`Repeat Item`'s Duration** *(in minutes; rounded to integer `1..1440`)*
        - `caloriesBurned` (**Number**): **`Repeat Item`'s Calories / Active Energy** *(in `kcal`; rounded to integer `0..10000`)*
        - `intensity` (**Text**): **`moderate`** *(allowed: `light`, `moderate`, `vigorous`)*
3. **End Repeat**

*Schedule:* **Shortcuts → Automation → `+` → Time of Day** (`8:10 AM`, **Daily**, **Run Immediately**) → **Run Shortcut** (`Sync Apple Health Workouts To Calora`).

