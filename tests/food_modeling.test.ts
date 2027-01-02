import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildServingOptions,
  computeRecipeNutrition,
  computeSavedMealTotals,
  convertServingAmount,
  GRAMS_PER_OZ,
  sanitizeFoodItemSnapshot,
  scaleNutrition,
} from '../src/utils/servings.ts';
import { FOOD_CATALOG } from '../src/data/foodCatalog.ts';

function getCatalog(id: string) {
  const item = FOOD_CATALOG.find((f) => f.id === id);
  assert.ok(item, `Missing catalog item ${id}`);
  return item;
}

test('buildServingOptions parses weight food (Chicken Breast 4 oz (113g))', () => {
  const chicken = getCatalog('cat-chicken-breast');
  const opts = buildServingOptions(chicken);
  const ids = opts.map((o) => o.id);
  assert.equal(ids[0], 'oz');
  assert.ok(ids.includes('g'));
  assert.ok(ids.includes('native'));

  const ozOpt = opts.find((o) => o.id === 'oz')!;
  const gOpt = opts.find((o) => o.id === 'g')!;
  assert.equal(ozOpt.defaultAmount, 4);

  const grams = convertServingAmount(4, ozOpt, gOpt);
  assert.ok(Math.abs(grams - 4 * GRAMS_PER_OZ) < 0.2, `expected ~113.4g, got ${grams}`);
  const backToOz = convertServingAmount(grams, gOpt, ozOpt);
  assert.equal(backToOz, 4);

  const scaledFromG = scaleNutrition(chicken, grams * gOpt.baseFactor);
  assert.equal(scaledFromG.calories, chicken.calories);
  assert.equal(scaledFromG.proteinG, chicken.proteinG);
});

test('buildServingOptions parses volume food (Milk 1 Cup (240ml)) with round-trip conversions', () => {
  const milk = getCatalog('cat-skim-milk');
  const opts = buildServingOptions(milk);
  const ids = opts.map((o) => o.id);
  assert.equal(ids[0], 'cup');
  assert.ok(ids.includes('tbsp'));
  assert.ok(ids.includes('fl oz'));
  assert.ok(ids.includes('ml'));

  const cupOpt = opts.find((o) => o.id === 'cup')!;
  const mlOpt = opts.find((o) => o.id === 'ml')!;
  const tbspOpt = opts.find((o) => o.id === 'tbsp')!;
  const flOzOpt = opts.find((o) => o.id === 'fl oz')!;

  assert.equal(convertServingAmount(1, cupOpt, mlOpt), 240);
  assert.equal(convertServingAmount(1, cupOpt, tbspOpt), 16);
  const flOz = convertServingAmount(1, cupOpt, flOzOpt);
  assert.ok(Math.abs(flOz - 8.12) < 0.1, `expected ~8.12 fl oz, got ${flOz}`);
  assert.equal(convertServingAmount(16, tbspOpt, cupOpt), 1);
});

test('buildServingOptions parses dual weight + volume hints (Oatmeal & Greek Yogurt)', () => {
  const oatmeal = getCatalog('cat-oatmeal-dry');
  const oatOpts = buildServingOptions(oatmeal);
  assert.equal(oatOpts[0].id, 'cup');
  assert.equal(oatOpts[0].defaultAmount, 0.5);
  assert.ok(oatOpts.some((o) => o.id === 'g'));
  assert.ok(oatOpts.some((o) => o.id === 'oz'));
  assert.ok(oatOpts.some((o) => o.id === 'tbsp'));

  const oatG = oatOpts.find((o) => o.id === 'g')!;
  assert.equal(oatG.defaultAmount, 40);

  const yogurt = getCatalog('cat-greek-yogurt');
  const yogOpts = buildServingOptions(yogurt);
  assert.equal(yogOpts[0].id, 'g');
  assert.equal(yogOpts[0].defaultAmount, 170);
  const yogCup = yogOpts.find((o) => o.id === 'cup')!;
  assert.ok(yogCup, 'Greek yogurt should unlock cup option from (¾ Cup)');
  assert.equal(yogCup.defaultAmount, 0.75);
  assert.equal(convertServingAmount(0.75, yogCup, yogOpts[0]), 170);
});

test('buildServingOptions supports countable each option and custom gramsPerServing/mlPerServing', () => {
  const eggs = getCatalog('cat-eggs-large');
  const eggOpts = buildServingOptions(eggs);
  assert.equal(eggOpts[0].id, 'native');
  const eachOpt = eggOpts.find((o) => o.id === 'each')!;
  assert.ok(eachOpt, 'Eggs (servingSize: 2) should expose each option');
  assert.equal(eachOpt.defaultAmount, 2);

  const oneEgg = scaleNutrition(eggs, 1 * eachOpt.baseFactor);
  assert.equal(oneEgg.calories, 70);
  assert.equal(oneEgg.proteinG, 6);

  const customOpts = buildServingOptions({
    servingSize: 1,
    servingUnit: 'scoop',
    gramsPerServing: 30,
    mlPerServing: 60,
  });
  assert.ok(customOpts.some((o) => o.id === 'g'));
  assert.ok(customOpts.some((o) => o.id === 'oz'));
  assert.ok(customOpts.some((o) => o.id === 'ml'));
  assert.ok(customOpts.some((o) => o.id === 'tbsp'));
});

test('scaleNutrition rounds integers and clamps bounds cleanly', () => {
  const res = scaleNutrition(
    {
      calories: 145.6,
      proteinG: 12.34,
      carbsG: 9.87,
      fatG: 4.44,
      satFatG: 1.56,
      sodiumMg: 210.4,
      fiberG: 2.34,
    },
    1.5,
  );
  assert.equal(res.calories, 218);
  assert.equal(res.sodiumMg, 316);
  assert.equal(res.proteinG, 18.5);
  assert.equal(res.carbsG, 14.8);
  assert.equal(res.fatG, 6.7);
  assert.equal(res.satFatG, 2.3);
  assert.equal(res.fiberG, 3.5);

  const clamped = scaleNutrition(
    { calories: 5000, proteinG: 500, carbsG: 500, fatG: 500, satFatG: 300, sodiumMg: 30000, fiberG: 300 },
    10,
  );
  assert.equal(clamped.calories, 10000);
  assert.equal(clamped.proteinG, 1000);
  assert.equal(clamped.satFatG, 500);
  assert.equal(clamped.sodiumMg, 50000);
});

test('computeRecipeNutrition aggregates ingredients, divides by yield, and handles totalGrams', () => {
  const ingredients = [
    {
      name: 'Chicken Breast',
      brand: 'Generic',
      servingAmount: 200,
      servingUnit: 'g',
      calories: 330,
      proteinG: 61.7,
      carbsG: 0,
      fatG: 7.1,
      satFatG: 1.9,
      sodiumMg: 148,
      fiberG: 0,
      grams: 200,
    },
    {
      name: 'Brown Rice',
      brand: 'Generic',
      servingAmount: 195,
      servingUnit: 'g',
      calories: 216,
      proteinG: 5,
      carbsG: 45,
      fatG: 1.8,
      satFatG: 0.4,
      sodiumMg: 10,
      fiberG: 3.5,
      grams: 195,
    },
  ];

  const auto = computeRecipeNutrition(ingredients, 2.5);
  assert.equal(auto.total.calories, 546);
  assert.equal(auto.computedTotalGrams, 395);
  assert.equal(auto.perServing.calories, 218);
  assert.equal(auto.perServing.proteinG, 26.7);
  assert.equal(auto.perServing.fiberG, 1.4);

  const overridden = computeRecipeNutrition(ingredients, 2, 350);
  assert.equal(overridden.computedTotalGrams, 350);
  assert.equal(overridden.perServing.calories, 273);

  const partialGrams = computeRecipeNutrition(
    [ingredients[0], { ...ingredients[1], grams: undefined }],
    2,
  );
  assert.equal(partialGrams.computedTotalGrams, undefined);
});

test('computeSavedMealTotals and sanitizeFoodItemSnapshot enforce Firestore bounds', () => {
  const sanitized = sanitizeFoodItemSnapshot({
    name: '  ',
    brand: 'A'.repeat(100),
    servingAmount: 99999,
    servingUnit: '  ',
    calories: -10,
    proteinG: 2000,
    carbsG: 12.345,
    fatG: 5,
    satFatG: 600,
    sodiumMg: 60000.6,
    fiberG: 2,
    grams: 0,
  });
  assert.equal(sanitized.name, 'Food');
  assert.equal(sanitized.brand.length, 80);
  assert.equal(sanitized.servingAmount, 5000);
  assert.equal(sanitized.servingUnit, 'serving');
  assert.equal(sanitized.calories, 0);
  assert.equal(sanitized.proteinG, 1000);
  assert.equal(sanitized.carbsG, 12.3);
  assert.equal(sanitized.satFatG, 500);
  assert.equal(sanitized.sodiumMg, 50000);
  assert.equal('grams' in sanitized, false);

  const totals = computeSavedMealTotals([
    {
      name: 'Eggs',
      brand: 'Farmhouse',
      servingAmount: 2,
      servingUnit: 'each',
      calories: 140,
      proteinG: 12,
      carbsG: 1,
      fatG: 10,
      satFatG: 3,
      sodiumMg: 140,
      fiberG: 0,
    },
    {
      name: 'Toast',
      brand: 'Bakery',
      servingAmount: 1,
      servingUnit: 'Slice (45g)',
      calories: 120,
      proteinG: 4,
      carbsG: 24,
      fatG: 0.5,
      satFatG: 0,
      sodiumMg: 230,
      fiberG: 1,
    },
  ]);
  assert.equal(totals.totalCalories, 260);
  assert.equal(totals.totalProteinG, 16);
  assert.equal(totals.totalCarbsG, 25);
  assert.equal(totals.totalFatG, 10.5);
  assert.equal(totals.totalSatFatG, 3);
  assert.equal(totals.totalSodiumMg, 370);
  assert.equal(totals.totalFiberG, 1);
});
