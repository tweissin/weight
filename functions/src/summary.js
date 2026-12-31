import { DEFAULT_PROFILE_TARGETS, MEAL_ORDER, MEAL_SHARES } from './constants.js';

function roundNutrient(value, decimals = 1) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function readValidNumber(raw, fallback, minVal, maxVal, warnings, fieldName) {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= minVal && raw <= maxVal) {
    return raw;
  }
  warnings.push(`profile_${fieldName}_fallback`);
  return fallback;
}

function readValidBool(raw, fallback, warnings, fieldName) {
  if (typeof raw === 'boolean') return raw;
  warnings.push(`profile_${fieldName}_fallback`);
  return fallback;
}

export function resolveProfileTargets(profileData, hasSavedProfile) {
  const warnings = [];
  if (!hasSavedProfile || !profileData || typeof profileData !== 'object') {
    return { targets: { ...DEFAULT_PROFILE_TARGETS }, warnings };
  }
  return {
    targets: {
      dailyCalorieBudget: Math.round(
        readValidNumber(profileData.dailyCalorieBudget, DEFAULT_PROFILE_TARGETS.dailyCalorieBudget, 1000, 8000, warnings, 'dailyCalorieBudget'),
      ),
      addExerciseBonus: readValidBool(
        profileData.addExerciseBonus,
        DEFAULT_PROFILE_TARGETS.addExerciseBonus,
        warnings,
        'addExerciseBonus',
      ),
      proteinGoalG: Math.round(
        readValidNumber(profileData.proteinGoalG, DEFAULT_PROFILE_TARGETS.proteinGoalG, 20, 400, warnings, 'proteinGoalG'),
      ),
      satFatLimitG: Math.round(
        readValidNumber(profileData.satFatLimitG, DEFAULT_PROFILE_TARGETS.satFatLimitG, 5, 100, warnings, 'satFatLimitG'),
      ),
      sodiumLimitMg: Math.round(
        readValidNumber(profileData.sodiumLimitMg, DEFAULT_PROFILE_TARGETS.sodiumLimitMg, 500, 6000, warnings, 'sodiumLimitMg'),
      ),
      fiberGoalG: Math.round(
        readValidNumber(profileData.fiberGoalG, DEFAULT_PROFILE_TARGETS.fiberGoalG, 5, 120, warnings, 'fiberGoalG'),
      ),
      carbsPct: Math.round(
        readValidNumber(profileData.carbsPct, DEFAULT_PROFILE_TARGETS.carbsPct, 5, 80, warnings, 'carbsPct'),
      ),
      fatPct: Math.round(
        readValidNumber(profileData.fatPct, DEFAULT_PROFILE_TARGETS.fatPct, 5, 80, warnings, 'fatPct'),
      ),
      proteinPct: Math.round(
        readValidNumber(profileData.proteinPct, DEFAULT_PROFILE_TARGETS.proteinPct, 5, 80, warnings, 'proteinPct'),
      ),
      dailyWaterGoalOz: Math.round(
        readValidNumber(profileData.dailyWaterGoalOz, DEFAULT_PROFILE_TARGETS.dailyWaterGoalOz, 8, 300, warnings, 'dailyWaterGoalOz'),
      ),
    },
    warnings,
  };
}

/**
 * Pure daily summary builder matching src/utils/calculations.ts computeDailySummary.
 */
export function buildDailySummary({
  date,
  profileData,
  hasSavedProfile,
  foodEntries,
  exerciseEntries,
  dailyStatusData,
  nowDate,
}) {
  const { targets: profile, warnings } = resolveProfileTargets(profileData, hasSavedProfile);

  const meals = {};
  for (const share of MEAL_SHARES) {
    meals[share.mealType] = {
      count: 0,
      calories: 0,
      proteinG: 0,
      carbsG: 0,
      fatG: 0,
      satFatG: 0,
      sodiumMg: 0,
      fiberG: 0,
      suggested: {
        calories: Math.round(profile.dailyCalorieBudget * share.pct),
        proteinG: Math.round(profile.proteinGoalG * share.pct),
        satFatG: Math.max(1, Math.round(profile.satFatLimitG * share.pct)),
        sodiumMg: Math.round(profile.sodiumLimitMg * share.pct),
        fiberG: Math.max(1, Math.round(profile.fiberGoalG * share.pct)),
      },
    };
  }

  let foodCalories = 0;
  let proteinG = 0;
  let carbsG = 0;
  let fatG = 0;
  let satFatG = 0;
  let sodiumMg = 0;
  let fiberG = 0;

  for (const f of foodEntries) {
    const cal = Number(f.calories) || 0;
    const p = Number(f.proteinG) || 0;
    const c = Number(f.carbsG) || 0;
    const ft = Number(f.fatG) || 0;
    const sf = Number(f.satFatG) || 0;
    const na = Number(f.sodiumMg) || 0;
    const fib = Number(f.fiberG) || 0;

    foodCalories += cal;
    proteinG += p;
    carbsG += c;
    fatG += ft;
    satFatG += sf;
    sodiumMg += na;
    fiberG += fib;

    const bucket = meals[f.mealType];
    if (bucket) {
      bucket.count += 1;
      bucket.calories += cal;
      bucket.proteinG += p;
      bucket.carbsG += c;
      bucket.fatG += ft;
      bucket.satFatG += sf;
      bucket.sodiumMg += na;
      bucket.fiberG += fib;
    }
  }

  for (const mealType of MEAL_ORDER) {
    const b = meals[mealType];
    b.calories = Math.round(b.calories);
    b.proteinG = roundNutrient(b.proteinG, 1);
    b.carbsG = roundNutrient(b.carbsG, 1);
    b.fatG = roundNutrient(b.fatG, 1);
    b.satFatG = roundNutrient(b.satFatG, 1);
    b.sodiumMg = Math.round(b.sodiumMg);
    b.fiberG = roundNutrient(b.fiberG, 1);
  }

  const exerciseCaloriesBurned = Math.round(
    exerciseEntries.reduce((sum, e) => sum + (Number(e.caloriesBurned) || 0), 0),
  );
  const roundedFoodCalories = Math.round(foodCalories);
  const effectiveBudget =
    profile.dailyCalorieBudget + (profile.addExerciseBonus ? exerciseCaloriesBurned : 0);

  const summary = {
    date,
    hasSavedProfile: Boolean(hasSavedProfile),
    budget: {
      dailyCalorieBudget: profile.dailyCalorieBudget,
      addExerciseBonus: profile.addExerciseBonus,
      exerciseCaloriesBurned,
      effectiveBudget,
      foodCalories: roundedFoodCalories,
      remainingCalories: effectiveBudget - roundedFoodCalories,
    },
    nutrients: {
      totals: {
        proteinG: roundNutrient(proteinG, 1),
        carbsG: roundNutrient(carbsG, 1),
        fatG: roundNutrient(fatG, 1),
        satFatG: roundNutrient(satFatG, 1),
        sodiumMg: Math.round(sodiumMg),
        fiberG: roundNutrient(fiberG, 1),
      },
      targets: {
        proteinGoalG: profile.proteinGoalG,
        satFatLimitG: profile.satFatLimitG,
        sodiumLimitMg: profile.sodiumLimitMg,
        fiberGoalG: profile.fiberGoalG,
        carbsPct: profile.carbsPct,
        fatPct: profile.fatPct,
        proteinPct: profile.proteinPct,
      },
    },
    meals,
    dailyStatus: {
      isDoneLogging:
        dailyStatusData && typeof dailyStatusData.isDoneLogging === 'boolean'
          ? dailyStatusData.isDoneLogging
          : false,
      waterOz:
        dailyStatusData && Number.isFinite(Number(dailyStatusData.waterOz))
          ? Math.max(0, Math.round(Number(dailyStatusData.waterOz)))
          : 0,
      waterGoalOz:
        dailyStatusData &&
        Number.isFinite(Number(dailyStatusData.waterGoalOz)) &&
        Number(dailyStatusData.waterGoalOz) >= 8
          ? Math.round(Number(dailyStatusData.waterGoalOz))
          : profile.dailyWaterGoalOz,
    },
  };

  if (nowDate) {
    summary.generatedAt = nowDate.toISOString();
  }

  return { summary, warnings };
}

const ACTIVITY_MULTIPLIERS = Object.freeze({
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  very_active: 1.9,
});

/**
 * Mirrors src/utils/calculations.ts calculateBMR / calculateTDEE / calculateRecommendedBudget.
 * Returns null if any required profile field is missing or out of bounds so malformed profiles
 * never corrupt dailyCalorieBudget.
 */
export function calculateRecommendedBudgetFromProfile(profileData, nextWeightLbs) {
  if (!profileData || typeof profileData !== 'object') return null;
  if (typeof nextWeightLbs !== 'number' || !Number.isFinite(nextWeightLbs) || nextWeightLbs < 50 || nextWeightLbs > 1000) {
    return null;
  }
  const { heightCm, age, sex, activityLevel, weeklyPaceLbs } = profileData;
  if (typeof heightCm !== 'number' || !Number.isFinite(heightCm) || heightCm < 90 || heightCm > 260) {
    return null;
  }
  if (typeof age !== 'number' || !Number.isFinite(age) || age < 13 || age > 120) {
    return null;
  }
  if (sex !== 'male' && sex !== 'female' && sex !== 'other') {
    return null;
  }
  const multiplier = ACTIVITY_MULTIPLIERS[activityLevel];
  if (typeof multiplier !== 'number') {
    return null;
  }
  if (typeof weeklyPaceLbs !== 'number' || !Number.isFinite(weeklyPaceLbs) || weeklyPaceLbs < -2 || weeklyPaceLbs > 2) {
    return null;
  }

  const weightKg = nextWeightLbs * 0.45359237;
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
  const bmr = sex === 'male' ? Math.round(base + 5) : sex === 'female' ? Math.round(base - 161) : Math.round(base - 78);
  const tdee = Math.round(bmr * multiplier);
  const raw = Math.round(tdee + weeklyPaceLbs * 500);
  const floor = sex === 'male' ? 1500 : sex === 'female' ? 1200 : 1350;
  const recommended = Math.min(8000, Math.max(floor, raw));
  return Math.min(8000, Math.max(1000, Math.round(recommended)));
}
