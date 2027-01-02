import type { FoodItemSnapshot } from '../types.ts';
import { clampNumber, roundNutrient } from './calculations.ts';

export const GRAMS_PER_OZ = 28.3495;
export const ML_PER_CUP = 240;
export const ML_PER_TBSP = 15;
export const ML_PER_FL_OZ = 29.5735;

export interface NutritionBase {
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  satFatG: number;
  sodiumMg: number;
  fiberG: number;
}

export interface ServingOption {
  id: string; // 'native' | 'g' | 'oz' | 'cup' | 'ml' | 'tbsp' | 'fl oz' | 'each'
  label: string;
  logUnit: string;
  defaultAmount: number;
  baseFactor: number; // Base servings per 1 unit of this option
  gramsPerUnit?: number;
  quickAmounts: number[];
}

export interface ServingMetaInput {
  servingSize: number;
  servingUnit: string;
  gramsPerServing?: number;
  mlPerServing?: number;
}

type CanonicalUnit = 'g' | 'oz' | 'cup' | 'ml' | 'tbsp' | 'fl oz';

const UNICODE_FRACTIONS: Record<string, number> = {
  '¼': 0.25,
  '½': 0.5,
  '¾': 0.75,
  '⅓': 1 / 3,
  '⅔': 2 / 3,
  '⅛': 0.125,
};

const COUNTABLE_UNIT_PATTERNS = [
  'each',
  'egg',
  'eggs',
  'slice',
  'slices',
  'muffin',
  'muffins',
  'bar',
  'bars',
  'patty',
  'patties',
  'bagel',
  'bagels',
  'pancake',
  'pancakes',
  'stick',
  'sticks',
  'can',
  'cans',
  'scoop',
  'scoops',
  'medium',
  'large',
  'small',
  'tortilla',
  'tortillas',
  'avocado',
  'piece',
  'pieces',
  'square',
  'squares',
  'cake',
  'cakes',
  'bowl',
  'bowls',
  'sandwich',
  'sandwiches',
  'serving',
  'servings',
  'cookie',
  'cookies',
  'roll',
  'rolls',
  'cracker',
  'crackers',
  'chip',
  'chips',
];

function parseFractionToken(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  if (s in UNICODE_FRACTIONS) return UNICODE_FRACTIONS[s];
  // Handle mixed unicode fractions like "1½"
  for (const [glyph, frac] of Object.entries(UNICODE_FRACTIONS)) {
    if (s.endsWith(glyph) && s.length > glyph.length) {
      const whole = Number(s.slice(0, -glyph.length).trim());
      if (Number.isFinite(whole)) return whole + frac;
    }
  }
  const slashMatch = s.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  if (slashMatch) {
    const num = Number(slashMatch[1]);
    const den = Number(slashMatch[2]);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) return num / den;
  }
  const num = Number(s);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function normalizeUnitToken(rawUnit: string): CanonicalUnit | null {
  const u = rawUnit.trim().toLowerCase().replace(/\s+/g, ' ');
  if (u === 'g' || u === 'gram' || u === 'grams') return 'g';
  if (u === 'oz' || u === 'ounce' || u === 'ounces') return 'oz';
  if (u === 'fl oz' || u === 'floz' || u === 'fluid oz' || u === 'fluid ounce' || u === 'fluid ounces') {
    return 'fl oz';
  }
  if (u === 'ml' || u === 'milliliter' || u === 'milliliters') return 'ml';
  if (u === 'cup' || u === 'cups') return 'cup';
  if (u === 'tbsp' || u === 'tablespoon' || u === 'tablespoons' || u === 'tbs') return 'tbsp';
  return null;
}

function unitToGrams(amount: number, unit: CanonicalUnit): number | null {
  if (unit === 'g') return amount;
  if (unit === 'oz') return amount * GRAMS_PER_OZ;
  return null;
}

function unitToMl(amount: number, unit: CanonicalUnit): number | null {
  if (unit === 'ml') return amount;
  if (unit === 'cup') return amount * ML_PER_CUP;
  if (unit === 'tbsp') return amount * ML_PER_TBSP;
  if (unit === 'fl oz') return amount * ML_PER_FL_OZ;
  return null;
}

function parseLeadingUnit(servingUnit: string): CanonicalUnit | null {
  const trimmed = servingUnit.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/^(fl\s*oz|fluid\s+ounces?|cups?|tablespoons?|tbsp|tbs|milliliters?|ml|ounces?|oz|grams?|g)(?:\b|\s|\(|$)/i);
  if (!match) return null;
  return normalizeUnitToken(match[1]);
}

function isCountableUnit(servingUnit: string): boolean {
  const firstWord = servingUnit
    .trim()
    .toLowerCase()
    .replace(/\(.*?\)/g, '')
    .trim()
    .split(/\s+/)[0];
  return Boolean(firstWord && COUNTABLE_UNIT_PATTERNS.includes(firstWord));
}

function parseParentheticalHints(servingUnit: string): { grams?: number; ml?: number } {
  const hints: { grams?: number; ml?: number } = {};
  const matches = servingUnit.matchAll(/\(([^)]+)\)/g);
  for (const m of matches) {
    const inside = m[1].trim();
    const tokenMatch = inside.match(
      /^(\d+\s*[¼½¾⅓⅔⅛]|[¼½¾⅓⅔⅛]|\d+(?:\.\d+)?\s*\/\s*\d+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(fl\s*oz|fluid\s+ounces?|cups?|tablespoons?|tbsp|tbs|milliliters?|ml|ounces?|oz|grams?|g)\b/i,
    );
    if (!tokenMatch) continue;
    const qty = parseFractionToken(tokenMatch[1]);
    const unit = normalizeUnitToken(tokenMatch[2]);
    if (!qty || !unit) continue;
    const g = unitToGrams(qty, unit);
    if (g && g > 0 && !hints.grams) hints.grams = g;
    const ml = unitToMl(qty, unit);
    if (ml && ml > 0 && !hints.ml) hints.ml = ml;
  }
  return hints;
}

function formatNativeLabel(servingSize: number, servingUnit: string): string {
  const trimmed = servingUnit.trim() || 'serving';
  if (servingSize === 1) return trimmed;
  return `${servingSize} ${trimmed}`;
}

export function buildServingOptions(food: ServingMetaInput): ServingOption[] {
  const safeSize = Number.isFinite(food.servingSize) && food.servingSize > 0 ? food.servingSize : 1;
  const rawUnit = food.servingUnit.trim() || 'serving';
  const primaryCanonical = parseLeadingUnit(rawUnit);
  const parenHints = parseParentheticalHints(rawUnit);

  let gramsPerBase: number | undefined;
  if (typeof food.gramsPerServing === 'number' && Number.isFinite(food.gramsPerServing) && food.gramsPerServing > 0) {
    gramsPerBase = food.gramsPerServing;
  } else if (primaryCanonical) {
    const fromPrimary = unitToGrams(safeSize, primaryCanonical);
    if (fromPrimary && fromPrimary > 0) gramsPerBase = fromPrimary;
  }
  if (!gramsPerBase && parenHints.grams && parenHints.grams > 0) {
    gramsPerBase = parenHints.grams;
  }

  let mlPerBase: number | undefined;
  if (typeof food.mlPerServing === 'number' && Number.isFinite(food.mlPerServing) && food.mlPerServing > 0) {
    mlPerBase = food.mlPerServing;
  } else if (primaryCanonical) {
    const fromPrimary = unitToMl(safeSize, primaryCanonical);
    if (fromPrimary && fromPrimary > 0) mlPerBase = fromPrimary;
  }
  if (!mlPerBase && parenHints.ml && parenHints.ml > 0) {
    mlPerBase = parenHints.ml;
  }

  const options: ServingOption[] = [];
  const seen = new Set<string>();
  const addOption = (opt: ServingOption) => {
    if (seen.has(opt.id)) return;
    seen.add(opt.id);
    options.push(opt);
  };

  const makeWeightOption = (id: 'g' | 'oz'): ServingOption | null => {
    if (!gramsPerBase || gramsPerBase <= 0) return null;
    if (id === 'g') {
      return {
        id: 'g',
        label: 'g',
        logUnit: 'g',
        defaultAmount: clampNumber(roundNutrient(gramsPerBase, 1), 0.05, 5000),
        baseFactor: 1 / gramsPerBase,
        gramsPerUnit: 1,
        quickAmounts: [28, 50, 100, 150, 200],
      };
    }
    return {
      id: 'oz',
      label: 'oz',
      logUnit: 'oz',
      defaultAmount: clampNumber(roundNutrient(gramsPerBase / GRAMS_PER_OZ, 2), 0.05, 5000),
      baseFactor: GRAMS_PER_OZ / gramsPerBase,
      gramsPerUnit: GRAMS_PER_OZ,
      quickAmounts: [1, 2, 4, 6],
    };
  };

  const makeVolumeOption = (id: 'cup' | 'tbsp' | 'ml' | 'fl oz'): ServingOption | null => {
    if (!mlPerBase || mlPerBase <= 0) return null;
    const gPerMl = gramsPerBase && gramsPerBase > 0 ? gramsPerBase / mlPerBase : undefined;
    if (id === 'cup') {
      return {
        id: 'cup',
        label: 'cup',
        logUnit: 'cup',
        defaultAmount: clampNumber(roundNutrient(mlPerBase / ML_PER_CUP, 2), 0.05, 5000),
        baseFactor: ML_PER_CUP / mlPerBase,
        gramsPerUnit: gPerMl ? gPerMl * ML_PER_CUP : undefined,
        quickAmounts: [0.25, 0.5, 1, 1.5, 2],
      };
    }
    if (id === 'tbsp') {
      return {
        id: 'tbsp',
        label: 'tbsp',
        logUnit: 'tbsp',
        defaultAmount: clampNumber(roundNutrient(mlPerBase / ML_PER_TBSP, 1), 0.05, 5000),
        baseFactor: ML_PER_TBSP / mlPerBase,
        gramsPerUnit: gPerMl ? gPerMl * ML_PER_TBSP : undefined,
        quickAmounts: [1, 2, 3, 4],
      };
    }
    if (id === 'fl oz') {
      return {
        id: 'fl oz',
        label: 'fl oz',
        logUnit: 'fl oz',
        defaultAmount: clampNumber(roundNutrient(mlPerBase / ML_PER_FL_OZ, 1), 0.05, 5000),
        baseFactor: ML_PER_FL_OZ / mlPerBase,
        gramsPerUnit: gPerMl ? gPerMl * ML_PER_FL_OZ : undefined,
        quickAmounts: [4, 8, 12, 16],
      };
    }
    return {
      id: 'ml',
      label: 'ml',
      logUnit: 'ml',
      defaultAmount: clampNumber(Math.round(mlPerBase), 0.05, 5000),
      baseFactor: 1 / mlPerBase,
      gramsPerUnit: gPerMl,
      quickAmounts: [60, 120, 240, 360],
    };
  };

  // Primary option first
  if (primaryCanonical === 'g' || primaryCanonical === 'oz') {
    const primary = makeWeightOption(primaryCanonical);
    if (primary) addOption(primary);
  } else if (
    primaryCanonical === 'cup' ||
    primaryCanonical === 'tbsp' ||
    primaryCanonical === 'ml' ||
    primaryCanonical === 'fl oz'
  ) {
    const primary = makeVolumeOption(primaryCanonical);
    if (primary) addOption(primary);
  } else {
    const nativeLabel = formatNativeLabel(safeSize, rawUnit);
    addOption({
      id: 'native',
      label: nativeLabel,
      logUnit: nativeLabel.slice(0, 40),
      defaultAmount: 1,
      baseFactor: 1,
      gramsPerUnit: gramsPerBase,
      quickAmounts: [0.5, 1, 1.5, 2],
    });
    if (safeSize !== 1 && isCountableUnit(rawUnit)) {
      addOption({
        id: 'each',
        label: 'each',
        logUnit: 'each',
        defaultAmount: clampNumber(roundNutrient(safeSize, 2), 0.05, 5000),
        baseFactor: 1 / safeSize,
        gramsPerUnit: gramsPerBase ? gramsPerBase / safeSize : undefined,
        quickAmounts: [1, 2, 3, 4],
      });
    } else if (safeSize === 1 && isCountableUnit(rawUnit) && rawUnit.toLowerCase() !== 'each' && rawUnit.toLowerCase() !== 'serving') {
      // Keep native label primary; 'each' only needed when base servingSize > 1 or unit is literally 'each'
    }
  }

  // Compatible weight options
  if (gramsPerBase && gramsPerBase > 0) {
    const ozOpt = makeWeightOption('oz');
    const gOpt = makeWeightOption('g');
    if (ozOpt) addOption(ozOpt);
    if (gOpt) addOption(gOpt);
  }

  // Compatible volume options
  if (mlPerBase && mlPerBase > 0) {
    const cupOpt = makeVolumeOption('cup');
    const tbspOpt = makeVolumeOption('tbsp');
    const flOzOpt = makeVolumeOption('fl oz');
    const mlOpt = makeVolumeOption('ml');
    if (cupOpt) addOption(cupOpt);
    if (tbspOpt) addOption(tbspOpt);
    if (flOzOpt) addOption(flOzOpt);
    if (mlOpt) addOption(mlOpt);
  }

  // Ensure a native 'serving' fallback is present if primary was weight/volume but user thinks in servings
  if (primaryCanonical && !seen.has('native')) {
    const nativeLabel = formatNativeLabel(safeSize, rawUnit);
    addOption({
      id: 'native',
      label: 'serving',
      logUnit: nativeLabel.slice(0, 40),
      defaultAmount: 1,
      baseFactor: 1,
      gramsPerUnit: gramsPerBase,
      quickAmounts: [0.5, 1, 1.5, 2],
    });
  }

  return options;
}

export function convertServingAmount(
  amount: number,
  fromOption: ServingOption,
  toOption: ServingOption,
): number {
  const safeAmount = Number.isFinite(amount) && amount > 0 ? amount : fromOption.defaultAmount;
  const baseServings = safeAmount * fromOption.baseFactor;
  const converted = baseServings / toOption.baseFactor;
  const decimals = toOption.id === 'g' || toOption.id === 'ml' ? 1 : 2;
  return clampNumber(roundNutrient(converted, decimals), 0.05, 5000);
}

export function scaleNutrition(base: NutritionBase, baseServings: number): NutritionBase {
  const factor = Number.isFinite(baseServings) && baseServings > 0 ? baseServings : 0;
  return {
    calories: Math.round(clampNumber((Number(base.calories) || 0) * factor, 0, 10000)),
    proteinG: roundNutrient(clampNumber((Number(base.proteinG) || 0) * factor, 0, 1000), 1),
    carbsG: roundNutrient(clampNumber((Number(base.carbsG) || 0) * factor, 0, 1000), 1),
    fatG: roundNutrient(clampNumber((Number(base.fatG) || 0) * factor, 0, 1000), 1),
    satFatG: roundNutrient(clampNumber((Number(base.satFatG) || 0) * factor, 0, 500), 1),
    sodiumMg: Math.round(clampNumber((Number(base.sodiumMg) || 0) * factor, 0, 50000)),
    fiberG: roundNutrient(clampNumber((Number(base.fiberG) || 0) * factor, 0, 500), 1),
  };
}

export function sanitizeFoodItemSnapshot(item: FoodItemSnapshot): FoodItemSnapshot {
  const base: FoodItemSnapshot = {
    name: item.name.trim().slice(0, 120) || 'Food',
    brand: item.brand.trim().slice(0, 80),
    servingAmount: roundNutrient(clampNumber(Number(item.servingAmount) || 1, 0.05, 5000), 2),
    servingUnit: item.servingUnit.trim().slice(0, 40) || 'serving',
    calories: Math.round(clampNumber(Number(item.calories) || 0, 0, 10000)),
    proteinG: roundNutrient(clampNumber(Number(item.proteinG) || 0, 0, 1000), 1),
    carbsG: roundNutrient(clampNumber(Number(item.carbsG) || 0, 0, 1000), 1),
    fatG: roundNutrient(clampNumber(Number(item.fatG) || 0, 0, 1000), 1),
    satFatG: roundNutrient(clampNumber(Number(item.satFatG) || 0, 0, 500), 1),
    sodiumMg: Math.round(clampNumber(Number(item.sodiumMg) || 0, 0, 50000)),
    fiberG: roundNutrient(clampNumber(Number(item.fiberG) || 0, 0, 500), 1),
  };
  if (typeof item.grams === 'number' && Number.isFinite(item.grams) && item.grams >= 0.1) {
    base.grams = roundNutrient(clampNumber(item.grams, 0.1, 50000), 1);
  }
  return base;
}

export function computeRecipeNutrition(
  ingredients: FoodItemSnapshot[],
  servings: number,
  totalGramsOverride?: number,
): {
  total: NutritionBase;
  perServing: NutritionBase;
  computedTotalGrams: number | undefined;
} {
  const safeServings = clampNumber(Number(servings) || 1, 0.5, 100);
  const rawTotal = ingredients.reduce(
    (acc, ing) => ({
      calories: acc.calories + (Number(ing.calories) || 0),
      proteinG: acc.proteinG + (Number(ing.proteinG) || 0),
      carbsG: acc.carbsG + (Number(ing.carbsG) || 0),
      fatG: acc.fatG + (Number(ing.fatG) || 0),
      satFatG: acc.satFatG + (Number(ing.satFatG) || 0),
      sodiumMg: acc.sodiumMg + (Number(ing.sodiumMg) || 0),
      fiberG: acc.fiberG + (Number(ing.fiberG) || 0),
    }),
    { calories: 0, proteinG: 0, carbsG: 0, fatG: 0, satFatG: 0, sodiumMg: 0, fiberG: 0 },
  );

  const total: NutritionBase = {
    calories: Math.round(rawTotal.calories),
    proteinG: roundNutrient(rawTotal.proteinG, 1),
    carbsG: roundNutrient(rawTotal.carbsG, 1),
    fatG: roundNutrient(rawTotal.fatG, 1),
    satFatG: roundNutrient(rawTotal.satFatG, 1),
    sodiumMg: Math.round(rawTotal.sodiumMg),
    fiberG: roundNutrient(rawTotal.fiberG, 1),
  };

  const perServing = scaleNutrition(rawTotal, 1 / safeServings);

  let computedTotalGrams: number | undefined;
  if (
    typeof totalGramsOverride === 'number' &&
    Number.isFinite(totalGramsOverride) &&
    totalGramsOverride >= 1
  ) {
    computedTotalGrams = roundNutrient(clampNumber(totalGramsOverride, 1, 50000), 1);
  } else if (
    ingredients.length > 0 &&
    ingredients.every((ing) => typeof ing.grams === 'number' && Number.isFinite(ing.grams) && ing.grams > 0)
  ) {
    const sumGrams = ingredients.reduce((sum, ing) => sum + (ing.grams || 0), 0);
    if (sumGrams >= 1) {
      computedTotalGrams = roundNutrient(clampNumber(sumGrams, 1, 50000), 1);
    }
  }

  return { total, perServing, computedTotalGrams };
}

export function computeSavedMealTotals(items: FoodItemSnapshot[]): {
  totalCalories: number;
  totalProteinG: number;
  totalCarbsG: number;
  totalFatG: number;
  totalSatFatG: number;
  totalSodiumMg: number;
  totalFiberG: number;
} {
  const raw = items.reduce(
    (acc, item) => ({
      calories: acc.calories + (Number(item.calories) || 0),
      proteinG: acc.proteinG + (Number(item.proteinG) || 0),
      carbsG: acc.carbsG + (Number(item.carbsG) || 0),
      fatG: acc.fatG + (Number(item.fatG) || 0),
      satFatG: acc.satFatG + (Number(item.satFatG) || 0),
      sodiumMg: acc.sodiumMg + (Number(item.sodiumMg) || 0),
      fiberG: acc.fiberG + (Number(item.fiberG) || 0),
    }),
    { calories: 0, proteinG: 0, carbsG: 0, fatG: 0, satFatG: 0, sodiumMg: 0, fiberG: 0 },
  );

  return {
    totalCalories: Math.round(clampNumber(raw.calories, 0, 20000)),
    totalProteinG: roundNutrient(clampNumber(raw.proteinG, 0, 2000), 1),
    totalCarbsG: roundNutrient(clampNumber(raw.carbsG, 0, 2000), 1),
    totalFatG: roundNutrient(clampNumber(raw.fatG, 0, 2000), 1),
    totalSatFatG: roundNutrient(clampNumber(raw.satFatG, 0, 1000), 1),
    totalSodiumMg: Math.round(clampNumber(raw.sodiumMg, 0, 100000)),
    totalFiberG: roundNutrient(clampNumber(raw.fiberG, 0, 1000), 1),
  };
}
