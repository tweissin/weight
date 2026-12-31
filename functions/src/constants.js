export const COLLECTIONS = Object.freeze({
  FOOD_ENTRIES: 'weight_food_entries',
  CUSTOM_FOODS: 'weight_custom_foods',
  PROFILES: 'weight_profiles',
  DAILY_STATUS: 'weight_daily_status',
  WEIGHT_ENTRIES: 'weight_entries',
  EXERCISE_ENTRIES: 'weight_exercise_entries',
  AUDIT_LOG: 'weight_audit_log',
  IDEMPOTENCY: 'weight_idempotency',
  RATE_LIMITS: 'weight_rate_limits',
});

export const PHASE_A_SCOPES = Object.freeze([
  'read',
  'log_food',
  'edit_food',
  'manage_custom_foods',
]);

export const PHASE_B_SCOPES = Object.freeze([
  'log_weight',
  'log_exercise',
  'log_water',
  'mark_done',
]);

export const VALID_SCOPES = Object.freeze([...PHASE_A_SCOPES, ...PHASE_B_SCOPES]);

export const EXERCISE_CATEGORIES = Object.freeze([
  'cardio',
  'strength',
  'flexibility',
  'sports',
  'other',
]);

export const EXERCISE_INTENSITIES = Object.freeze(['light', 'moderate', 'vigorous']);

export const MEAL_ORDER = Object.freeze(['breakfast', 'lunch', 'dinner', 'snacks']);

export const FOOD_CATEGORIES = Object.freeze([
  'breakfast',
  'protein',
  'grains',
  'produce',
  'dairy',
  'snacks',
  'beverages',
  'meals',
  'other',
]);

// Exact mirror of DEFAULT_PROFILE target fields in src/types.ts.
export const DEFAULT_PROFILE_TARGETS = Object.freeze({
  dailyCalorieBudget: 1758,
  addExerciseBonus: true,
  proteinGoalG: 71,
  satFatLimitG: 12,
  sodiumLimitMg: 2000,
  fiberGoalG: 28,
  carbsPct: 40,
  fatPct: 30,
  proteinPct: 30,
  dailyWaterGoalOz: 64,
});

// Exact mirror of MEAL_SHARES in src/utils/calculations.ts.
export const MEAL_SHARES = Object.freeze([
  { mealType: 'breakfast', pct: 0.2 },
  { mealType: 'lunch', pct: 0.3 },
  { mealType: 'dinner', pct: 0.35 },
  { mealType: 'snacks', pct: 0.15 },
]);

export const LIMITS = Object.freeze({
  MAX_BODY_BYTES: 16 * 1024,
  MAX_FOODS_SCAN: 2000,
  MAX_CUSTOM_FOODS_SCAN: 2000,
  MAX_WEIGHT_SCAN: 2000,
  MAX_EXERCISE_SCAN: 2000,
  MAX_RANGE_DAYS: 90,
  MAX_WEIGHT_RANGE_DAYS: 3650,
  WRITE_PAST_DAYS_MAX: 730,
  WEIGHT_WRITE_PAST_DAYS_MAX: 3650,
  WRITE_FUTURE_DAYS_MAX: 1,
  WRITE_LIMIT_PER_MIN: 30,
  WRITE_LIMIT_PER_DAY: 200,
  PRE_AUTH_REQ_PER_MIN: 120,
  READ_LIMIT_PER_MIN: 60,
  WRITE_ERR_LIMIT_PER_MIN: 60,
  IDEMPOTENCY_TTL_MS: 24 * 60 * 60 * 1000,
  AUDIT_TTL_MS: 365 * 24 * 60 * 60 * 1000,
  MINUTE_BUCKET_GRACE_MS: 5 * 60 * 1000,
  DAY_BUCKET_GRACE_MS: 24 * 60 * 60 * 1000,
  DEFAULT_LIST_LIMIT: 200,
  MAX_LIST_LIMIT: 500,
});

export const DOC_ID_REGEX = /^[A-Za-z0-9_-]{1,128}$/;
export const IDEMPOTENCY_KEY_REGEX = /^[A-Za-z0-9._:-]{8,128}$/;
export const SHA256_HEX_REGEX = /^[0-9a-f]{64}$/;
