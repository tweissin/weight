import type {
  ActivityLevel,
  DailyStatus,
  FoodEntry,
  MealNutrientTarget,
  MealType,
  Sex,
  UnitSystem,
  WeightLogEntry,
  WeightProfileData,
} from '../types';

export function getTodayStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function toDateStr(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shiftDateStr(dateStr: string, deltaDays: number): string {
  const dt = parseLocalDate(dateStr);
  dt.setDate(dt.getDate() + deltaDays);
  return toDateStr(dt);
}

export function formatHeaderDate(dateStr: string): string {
  const dt = parseLocalDate(dateStr);
  return dt.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export function formatShortDate(dateStr: string): string {
  const dt = parseLocalDate(dateStr);
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

export function formatMonthYear(dateStr: string): string {
  const dt = parseLocalDate(dateStr);
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric',
  });
}

export function formatNumericDate(dateStr: string): string {
  const dt = parseLocalDate(dateStr);
  const m = dt.getMonth() + 1;
  const d = dt.getDate();
  const y = String(dt.getFullYear()).slice(-2);
  return `${m}/${d}/${y}`;
}

export function daysBetween(startDateStr: string, endDateStr: string): number {
  const a = parseLocalDate(startDateStr).getTime();
  const b = parseLocalDate(endDateStr).getTime();
  return Math.round((b - a) / 86_400_000);
}

/** Returns Monday..Sunday date strings for the week containing dateStr. */
export function getMonToSunWeek(dateStr: string): string[] {
  const dt = parseLocalDate(dateStr);
  const day = dt.getDay(); // 0=Sun .. 6=Sat
  const offsetToMon = day === 0 ? -6 : 1 - day;
  const monday = new Date(dt);
  monday.setDate(dt.getDate() + offsetToMon);
  const result: string[] = [];
  for (let i = 0; i < 7; i++) {
    const cur = new Date(monday);
    cur.setDate(monday.getDate() + i);
    result.push(toDateStr(cur));
  }
  return result;
}

export function lbsToKg(lbs: number): number {
  return lbs * 0.45359237;
}

export function kgToLbs(kg: number): number {
  return kg / 0.45359237;
}

export function formatWeight(lbs: number, unit: UnitSystem, decimals = 1): string {
  if (unit === 'metric') {
    return `${lbsToKg(lbs).toFixed(decimals)} kg`;
  }
  return `${lbs.toFixed(decimals)} lbs`;
}

export function formatWeightValue(lbs: number, unit: UnitSystem, decimals = 1): string {
  if (unit === 'metric') {
    return lbsToKg(lbs).toFixed(decimals);
  }
  return lbs.toFixed(decimals);
}

export function cmToFtIn(cm: number): { feet: number; inches: number } {
  const totalIn = Math.round(cm / 2.54);
  return {
    feet: Math.floor(totalIn / 12),
    inches: totalIn % 12,
  };
}

export function ftInToCm(feet: number, inches: number): number {
  return Math.round((feet * 12 + inches) * 2.54);
}

export function ozToMl(oz: number): number {
  return Math.round(oz * 29.5735);
}

export function mlToOz(ml: number): number {
  return ml / 29.5735;
}

export function formatWater(oz: number, unit: UnitSystem): string {
  if (unit === 'metric') {
    return `${ozToMl(oz)} ml`;
  }
  return `${Math.round(oz)} oz`;
}

const ACTIVITY_MULTIPLIERS: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  very_active: 1.9,
};

export function calculateBMR(weightLbs: number, heightCm: number, age: number, sex: Sex): number {
  const weightKg = lbsToKg(weightLbs);
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
  if (sex === 'male') return Math.round(base + 5);
  if (sex === 'female') return Math.round(base - 161);
  return Math.round(base - 78);
}

export function calculateTDEE(
  weightLbs: number,
  heightCm: number,
  age: number,
  sex: Sex,
  activityLevel: ActivityLevel,
): number {
  const bmr = calculateBMR(weightLbs, heightCm, age, sex);
  return Math.round(bmr * ACTIVITY_MULTIPLIERS[activityLevel]);
}

export function calculateRecommendedBudget(profile: {
  currentWeightLbs: number;
  heightCm: number;
  age: number;
  sex: Sex;
  activityLevel: ActivityLevel;
  weeklyPaceLbs: number;
}): number {
  const tdee = calculateTDEE(
    profile.currentWeightLbs,
    profile.heightCm,
    profile.age,
    profile.sex,
    profile.activityLevel,
  );
  // ~3500 kcal per pound => 500 kcal/day per lb/week
  const raw = Math.round(tdee + profile.weeklyPaceLbs * 500);
  const floor = profile.sex === 'male' ? 1500 : profile.sex === 'female' ? 1200 : 1350;
  return Math.min(8000, Math.max(floor, raw));
}

export function calculateBMI(weightLbs: number, heightCm: number): number {
  const heightM = heightCm / 100;
  if (heightM <= 0) return 0;
  return Number((lbsToKg(weightLbs) / (heightM * heightM)).toFixed(1));
}

export function getBmiCategory(bmi: number): string {
  if (bmi < 18.5) return 'Underweight';
  if (bmi < 25) return 'Healthy';
  if (bmi < 30) return 'Overweight';
  return 'Obese';
}

export function calculateMacroTargetsG(
  calories: number,
  proteinPct: number,
  carbsPct: number,
  fatPct: number,
): { proteinG: number; carbsG: number; fatG: number } {
  return {
    proteinG: Math.round((calories * (proteinPct / 100)) / 4),
    carbsG: Math.round((calories * (carbsPct / 100)) / 4),
    fatG: Math.round((calories * (fatPct / 100)) / 9),
  };
}

const MEAL_SHARES: { mealType: MealType; label: string; pct: number }[] = [
  { mealType: 'breakfast', label: 'Breakfast', pct: 0.2 },
  { mealType: 'lunch', label: 'Lunch', pct: 0.3 },
  { mealType: 'dinner', label: 'Dinner', pct: 0.35 },
  { mealType: 'snacks', label: 'Snacks', pct: 0.15 },
];

export function calculateMealSuggestions(profile: WeightProfileData): MealNutrientTarget[] {
  return MEAL_SHARES.map(({ mealType, label, pct }) => ({
    mealType,
    label,
    calories: Math.round(profile.dailyCalorieBudget * pct),
    proteinG: Math.round(profile.proteinGoalG * pct),
    satFatG: Math.max(1, Math.round(profile.satFatLimitG * pct)),
    sodiumMg: Math.round(profile.sodiumLimitMg * pct),
    fiberG: Math.max(1, Math.round(profile.fiberGoalG * pct)),
  }));
}

export function calculateExerciseCalories(
  met: number,
  weightLbs: number,
  durationMin: number,
): number {
  const weightKg = lbsToKg(weightLbs);
  return Math.max(1, Math.round(met * 3.5 * weightKg * (durationMin / 200)));
}

export function calculateProjectedGoal(
  currentWeightLbs: number,
  goalWeightLbs: number,
  weeklyPaceLbs: number,
  fromDateStr: string = getTodayStr(),
): { daysToGoal: number | null; projectedDateStr: string | null } {
  const diff = goalWeightLbs - currentWeightLbs;
  if (Math.abs(diff) < 0.1) {
    return { daysToGoal: 0, projectedDateStr: fromDateStr };
  }
  if (weeklyPaceLbs === 0) {
    return { daysToGoal: null, projectedDateStr: null };
  }
  // Ensure pace moves toward goal
  if ((diff < 0 && weeklyPaceLbs > 0) || (diff > 0 && weeklyPaceLbs < 0)) {
    return { daysToGoal: null, projectedDateStr: null };
  }
  const weeks = Math.abs(diff / weeklyPaceLbs);
  const days = Math.max(1, Math.round(weeks * 7));
  return {
    daysToGoal: days,
    projectedDateStr: shiftDateStr(fromDateStr, days),
  };
}

export function formatPaceLabel(weeklyPaceLbs: number, unit: UnitSystem): string {
  const abs = Math.abs(weeklyPaceLbs);
  if (abs < 0.05) return 'Maintain current weight';
  const verb = weeklyPaceLbs < 0 ? 'Lose' : 'Gain';
  if (unit === 'metric') {
    return `${verb} ${lbsToKg(abs).toFixed(2)} kg per week`;
  }
  const pretty =
    Math.abs(abs - 0.5) < 0.01
      ? '½'
      : Math.abs(abs - 1.5) < 0.01
        ? '1½'
        : Number.isInteger(abs)
          ? String(abs)
          : abs.toFixed(1);
  return `${verb} ${pretty} lb per week`;
}

/** 10-day rolling average ending on or before asOfDateStr. */
export function calculate10DayAverageWeight(
  entries: WeightLogEntry[],
  asOfDateStr: string,
): number | null {
  const windowStart = shiftDateStr(asOfDateStr, -9);
  const inWindow = entries.filter((e) => e.date >= windowStart && e.date <= asOfDateStr);
  if (inWindow.length === 0) return null;
  const sum = inWindow.reduce((acc, e) => acc + e.weightLbs, 0);
  return Number((sum / inWindow.length).toFixed(1));
}

export function calculateLoggingStreak(
  dailyStatuses: DailyStatus[],
  foodEntries: FoodEntry[],
  todayStr: string,
): { streakDays: number; weekLogged: Record<string, boolean> } {
  const loggedDates = new Set<string>();
  for (const s of dailyStatuses) {
    if (s.isDoneLogging) loggedDates.add(s.date);
  }
  for (const f of foodEntries) {
    loggedDates.add(f.date);
  }

  let streak = 0;
  let cursor = todayStr;
  // Allow streak to stay alive if today hasn't been logged yet, checking yesterday
  if (!loggedDates.has(cursor)) {
    cursor = shiftDateStr(todayStr, -1);
  }
  while (loggedDates.has(cursor)) {
    streak += 1;
    cursor = shiftDateStr(cursor, -1);
  }

  const week = getMonToSunWeek(todayStr);
  const weekLogged: Record<string, boolean> = {};
  for (const d of week) {
    weekLogged[d] = loggedDates.has(d);
  }
  return { streakDays: streak, weekLogged };
}

export interface MilestoneStep {
  lbs: number;
  label: string;
  comparison: string;
  achieved: boolean;
}

const MILESTONE_DEFS: { lbs: number; comparison: string }[] = [
  { lbs: 2, comparison: 'A pineapple' },
  { lbs: 5, comparison: 'A bag of flour' },
  { lbs: 10, comparison: 'A bowling ball' },
  { lbs: 15, comparison: 'A dozen grapefruit' },
  { lbs: 20, comparison: 'A car tire' },
  { lbs: 25, comparison: 'A toddler' },
  { lbs: 30, comparison: 'A microwave' },
  { lbs: 40, comparison: 'A carry-on suitcase' },
  { lbs: 50, comparison: 'A bale of hay' },
];

export function calculateMilestones(
  startWeightLbs: number,
  currentWeightLbs: number,
  goalWeightLbs: number,
): {
  lostSoFar: number;
  currentMilestone: MilestoneStep | null;
  nextMilestone: MilestoneStep;
  progressPct: number;
  all: MilestoneStep[];
} {
  const isLossGoal = goalWeightLbs <= startWeightLbs;
  const lostSoFar = Number(
    (isLossGoal ? startWeightLbs - currentWeightLbs : currentWeightLbs - startWeightLbs).toFixed(1),
  );
  const totalGoalDelta = Math.max(2, Math.abs(goalWeightLbs - startWeightLbs));

  const all: MilestoneStep[] = MILESTONE_DEFS.filter(
    (m) => m.lbs <= Math.max(10, Math.ceil(totalGoalDelta / 5) * 5),
  ).map((m) => ({
    lbs: m.lbs,
    label: `${m.lbs} lbs`,
    comparison: m.comparison,
    achieved: lostSoFar >= m.lbs,
  }));

  if (all.length === 0) {
    all.push({ lbs: 2, label: '2 lbs', comparison: 'A pineapple', achieved: lostSoFar >= 2 });
  }

  let currentMilestone: MilestoneStep | null = null;
  let nextMilestone: MilestoneStep = all[0];

  for (let i = 0; i < all.length; i++) {
    if (all[i].achieved) {
      currentMilestone = all[i];
      nextMilestone = all[i + 1] ?? all[i];
    } else {
      nextMilestone = all[i];
      break;
    }
  }

  const floor = currentMilestone ? currentMilestone.lbs : 0;
  const ceil = nextMilestone.lbs;
  const span = Math.max(0.1, ceil - floor);
  const pct =
    currentMilestone && currentMilestone.lbs === nextMilestone.lbs
      ? 100
      : Math.max(0, Math.min(100, Math.round(((lostSoFar - floor) / span) * 100)));

  return {
    lostSoFar,
    currentMilestone,
    nextMilestone,
    progressPct: pct,
    all,
  };
}

export function roundNutrient(value: number, decimals = 1): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export interface DailySummaryMealTotals {
  count: number;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  satFatG: number;
  sodiumMg: number;
  fiberG: number;
  suggested: {
    calories: number;
    proteinG: number;
    satFatG: number;
    sodiumMg: number;
    fiberG: number;
  };
}

export interface DailySummaryResult {
  date: string;
  hasSavedProfile: boolean;
  budget: {
    dailyCalorieBudget: number;
    addExerciseBonus: boolean;
    exerciseCaloriesBurned: number;
    effectiveBudget: number;
    foodCalories: number;
    remainingCalories: number;
  };
  nutrients: {
    totals: {
      proteinG: number;
      carbsG: number;
      fatG: number;
      satFatG: number;
      sodiumMg: number;
      fiberG: number;
    };
    targets: {
      proteinGoalG: number;
      satFatLimitG: number;
      sodiumLimitMg: number;
      fiberGoalG: number;
      carbsPct: number;
      fatPct: number;
      proteinPct: number;
    };
  };
  meals: Record<MealType, DailySummaryMealTotals>;
  dailyStatus: {
    isDoneLogging: boolean;
    waterOz: number;
    waterGoalOz: number;
  };
}

/** Pure daily summary matching CalorieRing/LogView and functions/src/summary.js. */
export function computeDailySummary(params: {
  date: string;
  profile: WeightProfileData;
  hasSavedProfile: boolean;
  foodEntries: Pick<
    FoodEntry,
    'mealType' | 'calories' | 'proteinG' | 'carbsG' | 'fatG' | 'satFatG' | 'sodiumMg' | 'fiberG'
  >[];
  exerciseEntries: { caloriesBurned: number }[];
  dailyStatus?: Pick<DailyStatus, 'isDoneLogging' | 'waterOz' | 'waterGoalOz'> | null;
}): DailySummaryResult {
  const { date, profile, hasSavedProfile, foodEntries, exerciseEntries, dailyStatus } = params;
  const mealSuggestions = calculateMealSuggestions(profile);
  const mealOrder: MealType[] = ['breakfast', 'lunch', 'dinner', 'snacks'];

  const meals = {} as Record<MealType, DailySummaryMealTotals>;
  for (const mealType of mealOrder) {
    const sug = mealSuggestions.find((m) => m.mealType === mealType)!;
    meals[mealType] = {
      count: 0,
      calories: 0,
      proteinG: 0,
      carbsG: 0,
      fatG: 0,
      satFatG: 0,
      sodiumMg: 0,
      fiberG: 0,
      suggested: {
        calories: sug.calories,
        proteinG: sug.proteinG,
        satFatG: sug.satFatG,
        sodiumMg: sug.sodiumMg,
        fiberG: sug.fiberG,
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

  for (const mealType of mealOrder) {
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

  return {
    date,
    hasSavedProfile,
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
      isDoneLogging: dailyStatus?.isDoneLogging ?? false,
      waterOz: dailyStatus?.waterOz ?? 0,
      waterGoalOz: dailyStatus?.waterGoalOz ?? profile.dailyWaterGoalOz,
    },
  };
}

