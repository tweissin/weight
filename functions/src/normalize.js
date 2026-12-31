import crypto from 'node:crypto';
import { EXERCISE_CATEGORIES, EXERCISE_INTENSITIES, FOOD_CATEGORIES, LIMITS, MEAL_ORDER } from './constants.js';
import { isDateWithinWriteBounds, isValidCalendarDate } from './dates.js';

const MEAL_SET = new Set(MEAL_ORDER);
const CATEGORY_SET = new Set(FOOD_CATEGORIES);
const EXERCISE_CATEGORY_SET = new Set(EXERCISE_CATEGORIES);
const EXERCISE_INTENSITY_SET = new Set(EXERCISE_INTENSITIES);

const FOOD_ALLOWED_KEYS = new Set([
  'date',
  'mealType',
  'name',
  'brand',
  'servingUnit',
  'servingAmount',
  'calories',
  'proteinG',
  'carbsG',
  'fatG',
  'satFatG',
  'sodiumMg',
  'fiberG',
  'isQuickAdd',
]);

const CUSTOM_FOOD_ALLOWED_KEYS = new Set([
  'name',
  'brand',
  'category',
  'servingSize',
  'servingUnit',
  'calories',
  'proteinG',
  'carbsG',
  'fatG',
  'satFatG',
  'sodiumMg',
  'fiberG',
  'isFavorite',
]);

const WEIGHT_ALLOWED_KEYS = new Set(['weightLbs', 'weightKg', 'note']);

const EXERCISE_ALLOWED_KEYS = new Set([
  'date',
  'name',
  'category',
  'durationMin',
  'caloriesBurned',
  'intensity',
]);

const DAILY_STATUS_ALLOWED_KEYS = new Set([
  'isDoneLogging',
  'waterOz',
  'waterDeltaOz',
  'waterGoalOz',
]);

export function sha256Hex(input) {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

export function canonicalStringify(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalStringify).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalStringify(value[k])}`).join(',')}}`;
}

export function collapseSpaces(str) {
  return str.trim().replace(/\s+/g, ' ');
}

export function normalizeServingUnit(raw) {
  let u = collapseSpaces(raw);
  u = u.replace(/\bfl\.\s*oz\./gi, 'fl oz');
  u = u.replace(/\bfl\.\s*oz\b/gi, 'fl oz');
  u = u.replace(/\bfl\s+oz\./gi, 'fl oz');
  u = u.replace(/\btbsp\./gi, 'tbsp');
  u = u.replace(/\btsp\./gi, 'tsp');
  u = u.replace(/\boz\./gi, 'oz');
  u = u.replace(/\bml\./gi, 'ml');
  u = u.replace(/\bg\./gi, 'g');
  return collapseSpaces(u);
}

/**
 * Strips redundant brand prefix ("Brand Name") or suffix ("Name (Brand)")
 * when remaining name is non-empty, THEN applies safe leading capitalization
 * that preserves mixed-case words like "eBay" or "iPhone".
 */
export function normalizeNameWithBrand(rawName, rawBrand) {
  let name = collapseSpaces(rawName);
  const brand = typeof rawBrand === 'string' ? collapseSpaces(rawBrand) : '';

  if (brand.length > 0) {
    const lowerName = name.toLowerCase();
    const lowerBrand = brand.toLowerCase();
    const prefix = `${lowerBrand} `;
    const suffix = ` (${lowerBrand})`;

    if (lowerName.startsWith(prefix)) {
      const stripped = collapseSpaces(name.slice(prefix.length));
      if (stripped.length > 0) {
        name = stripped;
      }
    } else if (lowerName.endsWith(suffix)) {
      const stripped = collapseSpaces(name.slice(0, name.length - suffix.length));
      if (stripped.length > 0) {
        name = stripped;
      }
    }
  }

  if (/^[a-z](?![A-Z])/.test(name)) {
    name = name[0].toUpperCase() + name.slice(1);
  }

  return name;
}

export function normalizeMealType(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = collapseSpaces(raw).toLowerCase();
  if (cleaned === 'snack') return 'snacks';
  if (MEAL_SET.has(cleaned)) return cleaned;
  return null;
}

function roundTo(val, decimals) {
  if (decimals === 0) return Math.round(val);
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

function parseNonNegNumber(value, field, decimals, minVal, maxVal) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return { error: 'invalid_field', field, message: `${field} must be a finite number` };
  }
  if (value < 0) {
    return { error: 'invalid_field', field, message: `${field} must be non-negative` };
  }
  const rounded = roundTo(value, decimals);
  if (rounded < minVal || rounded > maxVal) {
    return {
      error: 'out_of_range',
      field,
      message: `${field} must be between ${minVal} and ${maxVal} after rounding`,
    };
  }
  return { value: rounded };
}

function checkPlainObjectAndKeys(body, allowedKeys) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'invalid_json', message: 'Request body must be a JSON object' };
  }
  const unknown = Object.keys(body).filter((k) => !allowedKeys.has(k));
  if (unknown.length > 0) {
    return { error: 'unknown_fields', fields: unknown };
  }
  return null;
}

function validateAndNormalizeDate(value, timeZone, nowDate) {
  if (typeof value !== 'string') {
    return { error: 'invalid_date', field: 'date', message: 'date must be YYYY-MM-DD' };
  }
  const cleaned = collapseSpaces(value);
  if (!isValidCalendarDate(cleaned)) {
    return { error: 'invalid_date', field: 'date', message: 'date must be a valid calendar date (YYYY-MM-DD)' };
  }
  if (!isDateWithinWriteBounds(cleaned, timeZone, nowDate)) {
    return {
      error: 'date_out_of_range',
      field: 'date',
      message: 'date must be within 730 days in the past and 1 day in the future',
    };
  }
  return { value: cleaned };
}

function parseStringField(value, field, minLen, maxLen, transform = collapseSpaces) {
  if (typeof value !== 'string') {
    return { error: 'invalid_field', field, message: `${field} must be a string` };
  }
  const cleaned = transform(value);
  if (cleaned.length < minLen || cleaned.length > maxLen) {
    return {
      error: 'invalid_field',
      field,
      message: `${field} length must be between ${minLen} and ${maxLen}`,
    };
  }
  return { value: cleaned };
}

export function normalizeAndValidateFoodCreate(body, timeZone, nowDate = new Date()) {
  const objErr = checkPlainObjectAndKeys(body, FOOD_ALLOWED_KEYS);
  if (objErr) return { error: objErr };

  if (body.date === undefined) return { error: { error: 'missing_field', field: 'date' } };
  if (body.mealType === undefined) return { error: { error: 'missing_field', field: 'mealType' } };
  if (body.name === undefined) return { error: { error: 'missing_field', field: 'name' } };
  if (body.calories === undefined) return { error: { error: 'missing_field', field: 'calories' } };

  const dateRes = validateAndNormalizeDate(body.date, timeZone, nowDate);
  if (dateRes.error) return { error: dateRes };

  const mealType = normalizeMealType(body.mealType);
  if (!mealType) {
    return { error: { error: 'invalid_field', field: 'mealType', message: 'Invalid mealType' } };
  }

  let brand = '';
  if (body.brand !== undefined) {
    const brandRes = parseStringField(body.brand, 'brand', 0, 80);
    if (brandRes.error) return { error: brandRes };
    brand = brandRes.value;
  }

  const nameRes = parseStringField(body.name, 'name', 1, 120, (s) => normalizeNameWithBrand(s, brand));
  if (nameRes.error) return { error: nameRes };

  let servingUnit = 'serving';
  if (body.servingUnit !== undefined) {
    const unitRes = parseStringField(body.servingUnit, 'servingUnit', 1, 40, normalizeServingUnit);
    if (unitRes.error) return { error: unitRes };
    servingUnit = unitRes.value;
  }

  const servingAmountRes = parseNonNegNumber(
    body.servingAmount === undefined ? 1 : body.servingAmount,
    'servingAmount',
    2,
    0.05,
    1000,
  );
  if (servingAmountRes.error) return { error: servingAmountRes };

  const caloriesRes = parseNonNegNumber(body.calories, 'calories', 0, 0, 10000);
  if (caloriesRes.error) return { error: caloriesRes };

  const proteinRes = parseNonNegNumber(body.proteinG === undefined ? 0 : body.proteinG, 'proteinG', 1, 0, 1000);
  if (proteinRes.error) return { error: proteinRes };

  const carbsRes = parseNonNegNumber(body.carbsG === undefined ? 0 : body.carbsG, 'carbsG', 1, 0, 1000);
  if (carbsRes.error) return { error: carbsRes };

  const fatRes = parseNonNegNumber(body.fatG === undefined ? 0 : body.fatG, 'fatG', 1, 0, 1000);
  if (fatRes.error) return { error: fatRes };

  const satFatRes = parseNonNegNumber(body.satFatG === undefined ? 0 : body.satFatG, 'satFatG', 1, 0, 500);
  if (satFatRes.error) return { error: satFatRes };

  const sodiumRes = parseNonNegNumber(body.sodiumMg === undefined ? 0 : body.sodiumMg, 'sodiumMg', 0, 0, 50000);
  if (sodiumRes.error) return { error: sodiumRes };

  const fiberRes = parseNonNegNumber(body.fiberG === undefined ? 0 : body.fiberG, 'fiberG', 1, 0, 500);
  if (fiberRes.error) return { error: fiberRes };

  let isQuickAdd = false;
  if (body.isQuickAdd !== undefined) {
    if (typeof body.isQuickAdd !== 'boolean') {
      return { error: { error: 'invalid_field', field: 'isQuickAdd', message: 'isQuickAdd must be a boolean' } };
    }
    isQuickAdd = body.isQuickAdd;
  }

  return {
    data: {
      date: dateRes.value,
      mealType,
      name: nameRes.value,
      brand,
      servingUnit,
      servingAmount: servingAmountRes.value,
      calories: caloriesRes.value,
      proteinG: proteinRes.value,
      carbsG: carbsRes.value,
      fatG: fatRes.value,
      satFatG: satFatRes.value,
      sodiumMg: sodiumRes.value,
      fiberG: fiberRes.value,
      isQuickAdd,
    },
  };
}

export function normalizeAndValidateFoodPatch(body, existing, timeZone, nowDate = new Date()) {
  const objErr = checkPlainObjectAndKeys(body, FOOD_ALLOWED_KEYS);
  if (objErr) return { error: objErr };

  const keys = Object.keys(body);
  if (keys.length === 0) {
    return { error: { error: 'empty_patch', message: 'At least one allowed field is required' } };
  }

  const updates = {};

  if (body.date !== undefined) {
    const r = validateAndNormalizeDate(body.date, timeZone, nowDate);
    if (r.error) return { error: r };
    updates.date = r.value;
  }
  if (body.mealType !== undefined) {
    const mt = normalizeMealType(body.mealType);
    if (!mt) return { error: { error: 'invalid_field', field: 'mealType', message: 'Invalid mealType' } };
    updates.mealType = mt;
  }
  let effectiveBrand = typeof existing.brand === 'string' ? existing.brand : '';
  if (body.brand !== undefined) {
    const r = parseStringField(body.brand, 'brand', 0, 80);
    if (r.error) return { error: r };
    updates.brand = r.value;
    effectiveBrand = r.value;
  }
  if (body.name !== undefined) {
    const r = parseStringField(body.name, 'name', 1, 120, (s) => normalizeNameWithBrand(s, effectiveBrand));
    if (r.error) return { error: r };
    updates.name = r.value;
  }
  if (body.servingUnit !== undefined) {
    const r = parseStringField(body.servingUnit, 'servingUnit', 1, 40, normalizeServingUnit);
    if (r.error) return { error: r };
    updates.servingUnit = r.value;
  }

  const numSpecs = [
    ['servingAmount', 2, 0.05, 1000],
    ['calories', 0, 0, 10000],
    ['proteinG', 1, 0, 1000],
    ['carbsG', 1, 0, 1000],
    ['fatG', 1, 0, 1000],
    ['satFatG', 1, 0, 500],
    ['sodiumMg', 0, 0, 50000],
    ['fiberG', 1, 0, 500],
  ];
  for (const [field, dec, minV, maxV] of numSpecs) {
    if (body[field] !== undefined) {
      const r = parseNonNegNumber(body[field], field, dec, minV, maxV);
      if (r.error) return { error: r };
      updates[field] = r.value;
    }
  }
  if (body.isQuickAdd !== undefined) {
    if (typeof body.isQuickAdd !== 'boolean') {
      return { error: { error: 'invalid_field', field: 'isQuickAdd', message: 'isQuickAdd must be a boolean' } };
    }
    updates.isQuickAdd = body.isQuickAdd;
  }

  return { updates };
}

export function normalizeAndValidateCustomFoodCreate(body) {
  const objErr = checkPlainObjectAndKeys(body, CUSTOM_FOOD_ALLOWED_KEYS);
  if (objErr) return { error: objErr };

  if (body.name === undefined) return { error: { error: 'missing_field', field: 'name' } };
  if (body.calories === undefined) return { error: { error: 'missing_field', field: 'calories' } };

  let brand = '';
  if (body.brand !== undefined) {
    const r = parseStringField(body.brand, 'brand', 0, 80);
    if (r.error) return { error: r };
    brand = r.value;
  }

  const nameRes = parseStringField(body.name, 'name', 1, 120, (s) => normalizeNameWithBrand(s, brand));
  if (nameRes.error) return { error: nameRes };

  let category = 'other';
  if (body.category !== undefined) {
    if (typeof body.category !== 'string') {
      return { error: { error: 'invalid_field', field: 'category' } };
    }
    const c = collapseSpaces(body.category).toLowerCase();
    if (!CATEGORY_SET.has(c)) {
      return { error: { error: 'invalid_field', field: 'category', message: 'Invalid category' } };
    }
    category = c;
  }

  const servingSizeRes = parseNonNegNumber(
    body.servingSize === undefined ? 1 : body.servingSize,
    'servingSize',
    2,
    0.05,
    5000,
  );
  if (servingSizeRes.error) return { error: servingSizeRes };

  let servingUnit = 'serving';
  if (body.servingUnit !== undefined) {
    const r = parseStringField(body.servingUnit, 'servingUnit', 1, 40, normalizeServingUnit);
    if (r.error) return { error: r };
    servingUnit = r.value;
  }

  const caloriesRes = parseNonNegNumber(body.calories, 'calories', 0, 0, 10000);
  if (caloriesRes.error) return { error: caloriesRes };

  const proteinRes = parseNonNegNumber(body.proteinG === undefined ? 0 : body.proteinG, 'proteinG', 1, 0, 1000);
  if (proteinRes.error) return { error: proteinRes };

  const carbsRes = parseNonNegNumber(body.carbsG === undefined ? 0 : body.carbsG, 'carbsG', 1, 0, 1000);
  if (carbsRes.error) return { error: carbsRes };

  const fatRes = parseNonNegNumber(body.fatG === undefined ? 0 : body.fatG, 'fatG', 1, 0, 1000);
  if (fatRes.error) return { error: fatRes };

  const satFatRes = parseNonNegNumber(body.satFatG === undefined ? 0 : body.satFatG, 'satFatG', 1, 0, 500);
  if (satFatRes.error) return { error: satFatRes };

  const sodiumRes = parseNonNegNumber(body.sodiumMg === undefined ? 0 : body.sodiumMg, 'sodiumMg', 0, 0, 50000);
  if (sodiumRes.error) return { error: sodiumRes };

  const fiberRes = parseNonNegNumber(body.fiberG === undefined ? 0 : body.fiberG, 'fiberG', 1, 0, 500);
  if (fiberRes.error) return { error: fiberRes };

  let isFavorite = false;
  if (body.isFavorite !== undefined) {
    if (typeof body.isFavorite !== 'boolean') {
      return { error: { error: 'invalid_field', field: 'isFavorite', message: 'isFavorite must be a boolean' } };
    }
    isFavorite = body.isFavorite;
  }

  return {
    data: {
      name: nameRes.value,
      brand,
      category,
      servingSize: servingSizeRes.value,
      servingUnit,
      calories: caloriesRes.value,
      proteinG: proteinRes.value,
      carbsG: carbsRes.value,
      fatG: fatRes.value,
      satFatG: satFatRes.value,
      sodiumMg: sodiumRes.value,
      fiberG: fiberRes.value,
      isFavorite,
    },
  };
}

export function normalizeAndValidateCustomFoodPatch(body, existing) {
  const objErr = checkPlainObjectAndKeys(body, CUSTOM_FOOD_ALLOWED_KEYS);
  if (objErr) return { error: objErr };

  if (Object.keys(body).length === 0) {
    return { error: { error: 'empty_patch', message: 'At least one allowed field is required' } };
  }

  const updates = {};

  let effectiveBrand = typeof existing.brand === 'string' ? existing.brand : '';
  if (body.brand !== undefined) {
    const r = parseStringField(body.brand, 'brand', 0, 80);
    if (r.error) return { error: r };
    updates.brand = r.value;
    effectiveBrand = r.value;
  }
  if (body.name !== undefined) {
    const r = parseStringField(body.name, 'name', 1, 120, (s) => normalizeNameWithBrand(s, effectiveBrand));
    if (r.error) return { error: r };
    updates.name = r.value;
  }
  if (body.category !== undefined) {
    if (typeof body.category !== 'string') return { error: { error: 'invalid_field', field: 'category' } };
    const c = collapseSpaces(body.category).toLowerCase();
    if (!CATEGORY_SET.has(c)) {
      return { error: { error: 'invalid_field', field: 'category', message: 'Invalid category' } };
    }
    updates.category = c;
  }
  if (body.servingUnit !== undefined) {
    const r = parseStringField(body.servingUnit, 'servingUnit', 1, 40, normalizeServingUnit);
    if (r.error) return { error: r };
    updates.servingUnit = r.value;
  }

  const numSpecs = [
    ['servingSize', 2, 0.05, 5000],
    ['calories', 0, 0, 10000],
    ['proteinG', 1, 0, 1000],
    ['carbsG', 1, 0, 1000],
    ['fatG', 1, 0, 1000],
    ['satFatG', 1, 0, 500],
    ['sodiumMg', 0, 0, 50000],
    ['fiberG', 1, 0, 500],
  ];
  for (const [field, dec, minV, maxV] of numSpecs) {
    if (body[field] !== undefined) {
      const r = parseNonNegNumber(body[field], field, dec, minV, maxV);
      if (r.error) return { error: r };
      updates[field] = r.value;
    }
  }
  if (body.isFavorite !== undefined) {
    if (typeof body.isFavorite !== 'boolean') {
      return { error: { error: 'invalid_field', field: 'isFavorite', message: 'isFavorite must be a boolean' } };
    }
    updates.isFavorite = body.isFavorite;
  }

  return { updates };
}

export function computeDiff(existing, updates) {
  const before = {};
  const after = {};
  const changedFields = [];
  for (const [key, nextVal] of Object.entries(updates)) {
    const prevVal = existing[key];
    if (prevVal !== nextVal) {
      before[key] = prevVal === undefined ? null : prevVal;
      after[key] = nextVal;
      changedFields.push(key);
    }
  }
  return { before, after, changedFields };
}

function parseSignedInt(value, field, minVal, maxVal) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return { error: 'invalid_field', field, message: `${field} must be a finite number` };
  }
  const rounded = Math.round(value);
  if (rounded < minVal || rounded > maxVal) {
    return {
      error: 'out_of_range',
      field,
      message: `${field} must be between ${minVal} and ${maxVal} after rounding`,
    };
  }
  return { value: rounded };
}

export function normalizeAndValidateWeightPut(body) {
  const objErr = checkPlainObjectAndKeys(body, WEIGHT_ALLOWED_KEYS);
  if (objErr) return { error: objErr };

  const hasLbs = body.weightLbs !== undefined;
  const hasKg = body.weightKg !== undefined;
  if (!hasLbs && !hasKg) {
    return { error: { error: 'missing_field', field: 'weightLbs' } };
  }
  if (hasLbs && hasKg) {
    return { error: { error: 'conflicting_fields', fields: ['weightLbs', 'weightKg'] } };
  }

  let rawLbs;
  const fieldName = hasLbs ? 'weightLbs' : 'weightKg';
  const rawVal = hasLbs ? body.weightLbs : body.weightKg;
  if (typeof rawVal !== 'number' || !Number.isFinite(rawVal) || rawVal < 0) {
    return { error: { error: 'invalid_field', field: fieldName, message: `${fieldName} must be a non-negative finite number` } };
  }
  rawLbs = hasLbs ? rawVal : rawVal / 0.45359237;

  const weightLbs = roundTo(rawLbs, 1);
  if (weightLbs < 50 || weightLbs > 1000) {
    return {
      error: {
        error: 'out_of_range',
        field: fieldName,
        message: 'weightLbs must be between 50 and 1000 after rounding',
      },
    };
  }

  const data = { weightLbs };
  if (body.note !== undefined) {
    const noteRes = parseStringField(body.note, 'note', 0, 200);
    if (noteRes.error) return { error: noteRes };
    data.note = noteRes.value;
  }

  return { data };
}

export function normalizeAndValidateExerciseCreate(body, timeZone, nowDate = new Date()) {
  const objErr = checkPlainObjectAndKeys(body, EXERCISE_ALLOWED_KEYS);
  if (objErr) return { error: objErr };

  if (body.date === undefined) return { error: { error: 'missing_field', field: 'date' } };
  if (body.name === undefined) return { error: { error: 'missing_field', field: 'name' } };
  if (body.durationMin === undefined) return { error: { error: 'missing_field', field: 'durationMin' } };
  if (body.caloriesBurned === undefined) return { error: { error: 'missing_field', field: 'caloriesBurned' } };

  const dateRes = validateAndNormalizeDate(body.date, timeZone, nowDate);
  if (dateRes.error) return { error: dateRes };

  const nameRes = parseStringField(body.name, 'name', 1, 100, (s) => normalizeNameWithBrand(s, ''));
  if (nameRes.error) return { error: nameRes };

  let category = 'cardio';
  if (body.category !== undefined) {
    if (typeof body.category !== 'string') {
      return { error: { error: 'invalid_field', field: 'category' } };
    }
    const c = collapseSpaces(body.category).toLowerCase();
    if (!EXERCISE_CATEGORY_SET.has(c)) {
      return { error: { error: 'invalid_field', field: 'category', message: 'Invalid exercise category' } };
    }
    category = c;
  }

  let intensity = 'moderate';
  if (body.intensity !== undefined) {
    if (typeof body.intensity !== 'string') {
      return { error: { error: 'invalid_field', field: 'intensity' } };
    }
    const i = collapseSpaces(body.intensity).toLowerCase();
    if (!EXERCISE_INTENSITY_SET.has(i)) {
      return { error: { error: 'invalid_field', field: 'intensity', message: 'Invalid exercise intensity' } };
    }
    intensity = i;
  }

  const durRes = parseNonNegNumber(body.durationMin, 'durationMin', 0, 1, 1440);
  if (durRes.error) return { error: durRes };

  const calRes = parseNonNegNumber(body.caloriesBurned, 'caloriesBurned', 0, 0, 10000);
  if (calRes.error) return { error: calRes };

  return {
    data: {
      date: dateRes.value,
      name: nameRes.value,
      category,
      durationMin: durRes.value,
      caloriesBurned: calRes.value,
      intensity,
    },
  };
}

export function normalizeAndValidateExercisePatch(body, existing, timeZone, nowDate = new Date()) {
  void existing;
  const objErr = checkPlainObjectAndKeys(body, EXERCISE_ALLOWED_KEYS);
  if (objErr) return { error: objErr };

  if (Object.keys(body).length === 0) {
    return { error: { error: 'empty_patch', message: 'At least one allowed field is required' } };
  }

  const updates = {};

  if (body.date !== undefined) {
    const r = validateAndNormalizeDate(body.date, timeZone, nowDate);
    if (r.error) return { error: r };
    updates.date = r.value;
  }
  if (body.name !== undefined) {
    const r = parseStringField(body.name, 'name', 1, 100, (s) => normalizeNameWithBrand(s, ''));
    if (r.error) return { error: r };
    updates.name = r.value;
  }
  if (body.category !== undefined) {
    if (typeof body.category !== 'string') {
      return { error: { error: 'invalid_field', field: 'category' } };
    }
    const c = collapseSpaces(body.category).toLowerCase();
    if (!EXERCISE_CATEGORY_SET.has(c)) {
      return { error: { error: 'invalid_field', field: 'category', message: 'Invalid exercise category' } };
    }
    updates.category = c;
  }
  if (body.intensity !== undefined) {
    if (typeof body.intensity !== 'string') {
      return { error: { error: 'invalid_field', field: 'intensity' } };
    }
    const i = collapseSpaces(body.intensity).toLowerCase();
    if (!EXERCISE_INTENSITY_SET.has(i)) {
      return { error: { error: 'invalid_field', field: 'intensity', message: 'Invalid exercise intensity' } };
    }
    updates.intensity = i;
  }
  if (body.durationMin !== undefined) {
    const r = parseNonNegNumber(body.durationMin, 'durationMin', 0, 1, 1440);
    if (r.error) return { error: r };
    updates.durationMin = r.value;
  }
  if (body.caloriesBurned !== undefined) {
    const r = parseNonNegNumber(body.caloriesBurned, 'caloriesBurned', 0, 0, 10000);
    if (r.error) return { error: r };
    updates.caloriesBurned = r.value;
  }

  return { updates };
}

export function normalizeAndValidateDailyStatusPatch(body) {
  const objErr = checkPlainObjectAndKeys(body, DAILY_STATUS_ALLOWED_KEYS);
  if (objErr) return { error: objErr };

  if (Object.keys(body).length === 0) {
    return { error: { error: 'empty_patch', message: 'At least one allowed field is required' } };
  }

  if (body.waterOz !== undefined && body.waterDeltaOz !== undefined) {
    return { error: { error: 'conflicting_fields', fields: ['waterOz', 'waterDeltaOz'] } };
  }

  const data = {};
  const requiredScopes = [];

  if (body.isDoneLogging !== undefined) {
    if (typeof body.isDoneLogging !== 'boolean') {
      return { error: { error: 'invalid_field', field: 'isDoneLogging', message: 'isDoneLogging must be a boolean' } };
    }
    data.isDoneLogging = body.isDoneLogging;
    requiredScopes.push('mark_done');
  }

  let touchesWater = false;
  if (body.waterOz !== undefined) {
    const r = parseNonNegNumber(body.waterOz, 'waterOz', 0, 0, 500);
    if (r.error) return { error: r };
    data.waterOz = r.value;
    touchesWater = true;
  }
  if (body.waterDeltaOz !== undefined) {
    const r = parseSignedInt(body.waterDeltaOz, 'waterDeltaOz', -500, 500);
    if (r.error) return { error: r };
    data.waterDeltaOz = r.value;
    touchesWater = true;
  }
  if (body.waterGoalOz !== undefined) {
    const r = parseNonNegNumber(body.waterGoalOz, 'waterGoalOz', 0, 8, 300);
    if (r.error) return { error: r };
    data.waterGoalOz = r.value;
    touchesWater = true;
  }

  if (touchesWater) {
    requiredScopes.push('log_water');
  }

  // Note: LIMITS is used by handler.js for date bounds; keeping import explicit here.
  void LIMITS;

  return { data, requiredScopes };
}
