export type UnitSystem = 'imperial' | 'metric';
export type Sex = 'female' | 'male' | 'other';
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'active' | 'very_active';
export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snacks';
export type ExerciseCategory = 'cardio' | 'strength' | 'flexibility' | 'sports' | 'other';
export type ExerciseIntensity = 'light' | 'moderate' | 'vigorous';
export type FoodCategory =
  | 'breakfast'
  | 'protein'
  | 'grains'
  | 'produce'
  | 'dairy'
  | 'snacks'
  | 'beverages'
  | 'meals'
  | 'other';

export type ActiveTab = 'dashboard' | 'log' | 'goals';
export type GoalTimeframe = '1W' | '1M' | '3M' | '6M' | '1Y' | 'All' | 'Plan';
export type EntrySource = 'web' | 'muse';

export interface WeightProfileData {
  ownerId: string;
  displayName: string;
  unitSystem: UnitSystem;
  sex: Sex;
  age: number;
  heightCm: number;
  startWeightLbs: number;
  startDate: string; // YYYY-MM-DD
  currentWeightLbs: number;
  goalWeightLbs: number;
  activityLevel: ActivityLevel;
  weeklyPaceLbs: number; // negative = lose, 0 = maintain, positive = gain
  dailyCalorieBudget: number;
  customBudgetOverride: boolean;
  addExerciseBonus: boolean;
  proteinGoalG: number;
  satFatLimitG: number;
  sodiumLimitMg: number;
  fiberGoalG: number;
  carbsPct: number;
  fatPct: number;
  proteinPct: number;
  dailyWaterGoalOz: number;
}

export interface WeightProfile extends WeightProfileData {
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FoodEntry {
  id: string;
  ownerId: string;
  date: string;
  mealType: MealType;
  name: string;
  brand: string;
  servingUnit: string;
  servingAmount: number;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  satFatG: number;
  sodiumMg: number;
  fiberG: number;
  isQuickAdd: boolean;
  version?: number;
  source?: EntrySource;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface NewFoodEntryInput {
  date: string;
  mealType: MealType;
  name: string;
  brand: string;
  servingUnit: string;
  servingAmount: number;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  satFatG: number;
  sodiumMg: number;
  fiberG: number;
  isQuickAdd: boolean;
}

export interface ExerciseEntry {
  id: string;
  ownerId: string;
  date: string;
  name: string;
  category: ExerciseCategory;
  durationMin: number;
  caloriesBurned: number;
  intensity: ExerciseIntensity;
  version?: number;
  source?: EntrySource;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface NewExerciseEntryInput {
  date: string;
  name: string;
  category: ExerciseCategory;
  durationMin: number;
  caloriesBurned: number;
  intensity: ExerciseIntensity;
}

export interface WeightLogEntry {
  id: string;
  ownerId: string;
  date: string;
  weightLbs: number;
  note: string;
  version?: number;
  source?: EntrySource;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DailyStatus {
  id: string;
  ownerId: string;
  date: string;
  isDoneLogging: boolean;
  waterOz: number;
  waterGoalOz: number;
  version?: number;
  source?: EntrySource;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CustomFood {
  id: string;
  ownerId: string;
  name: string;
  brand: string;
  category: FoodCategory;
  servingSize: number;
  servingUnit: string;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  satFatG: number;
  sodiumMg: number;
  fiberG: number;
  isFavorite: boolean;
  gramsPerServing?: number;
  mlPerServing?: number;
  version?: number;
  source?: EntrySource;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface NewCustomFoodInput {
  name: string;
  brand: string;
  category: FoodCategory;
  servingSize: number;
  servingUnit: string;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  satFatG: number;
  sodiumMg: number;
  fiberG: number;
  isFavorite: boolean;
  gramsPerServing?: number;
  mlPerServing?: number;
}

export interface CatalogFood {
  id: string;
  name: string;
  brand: string;
  category: FoodCategory;
  servingSize: number;
  servingUnit: string;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  satFatG: number;
  sodiumMg: number;
  fiberG: number;
  gramsPerServing?: number;
  mlPerServing?: number;
}

export interface FoodItemSnapshot {
  name: string;
  brand: string;
  servingAmount: number;
  servingUnit: string;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  satFatG: number;
  sodiumMg: number;
  fiberG: number;
  grams?: number;
}

export interface Recipe {
  id: string;
  ownerId: string;
  name: string;
  category: FoodCategory;
  servings: number;
  servingLabel: string;
  ingredients: FoodItemSnapshot[];
  calories: number; // per serving
  proteinG: number; // per serving
  carbsG: number; // per serving
  fatG: number; // per serving
  satFatG: number; // per serving
  sodiumMg: number; // per serving
  fiberG: number; // per serving
  totalGrams?: number;
  notes?: string;
  isFavorite: boolean;
  version?: number;
  source?: EntrySource;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface NewRecipeInput {
  name: string;
  category: FoodCategory;
  servings: number;
  servingLabel: string;
  ingredients: FoodItemSnapshot[];
  totalGrams?: number;
  notes?: string;
  isFavorite: boolean;
}

export interface SavedMeal {
  id: string;
  ownerId: string;
  name: string;
  defaultMealType: MealType;
  items: FoodItemSnapshot[];
  totalCalories: number;
  totalProteinG: number;
  totalCarbsG: number;
  totalFatG: number;
  totalSatFatG: number;
  totalSodiumMg: number;
  totalFiberG: number;
  isFavorite: boolean;
  version?: number;
  source?: EntrySource;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface NewSavedMealInput {
  name: string;
  defaultMealType: MealType;
  items: FoodItemSnapshot[];
  isFavorite: boolean;
}

export interface ExercisePreset {
  id: string;
  name: string;
  category: ExerciseCategory;
  defaultIntensity: ExerciseIntensity;
  metLight: number;
  metModerate: number;
  metVigorous: number;
}

export interface MealNutrientTarget {
  mealType: MealType;
  label: string;
  calories: number;
  proteinG: number;
  satFatG: number;
  sodiumMg: number;
  fiberG: number;
}

export const MEAL_LABELS: Record<MealType, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snacks: 'Snacks',
};

export const MEAL_ORDER: MealType[] = ['breakfast', 'lunch', 'dinner', 'snacks'];

export const DEFAULT_PROFILE: WeightProfileData = {
  ownerId: '',
  displayName: 'Guest',
  unitSystem: 'imperial',
  sex: 'male',
  age: 40,
  heightCm: 178,
  startWeightLbs: 205.7,
  startDate: '2026-08-21',
  currentWeightLbs: 201.9,
  goalWeightLbs: 180.0,
  activityLevel: 'light',
  weeklyPaceLbs: -1.5,
  dailyCalorieBudget: 1758,
  customBudgetOverride: false,
  addExerciseBonus: true,
  proteinGoalG: 71,
  satFatLimitG: 12,
  sodiumLimitMg: 2000,
  fiberGoalG: 28,
  carbsPct: 40,
  fatPct: 30,
  proteinPct: 30,
  dailyWaterGoalOz: 64,
};

export const ALLOWED_FOOD_CATEGORIES: FoodCategory[] = [
  'breakfast',
  'protein',
  'grains',
  'produce',
  'dairy',
  'snacks',
  'beverages',
  'meals',
  'other',
];

export const COMMON_SERVING_UNITS = ['g', 'oz', 'cup', 'ml', 'tbsp', 'each', 'serving'] as const;
export const MAX_RECIPE_INGREDIENTS = 20;
export const MAX_SAVED_MEAL_ITEMS = 20;
