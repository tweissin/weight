import test from 'node:test';
import assert from 'node:assert/strict';
import { getTodayInTimezone, isDateWithinWriteBounds, isValidCalendarDate } from '../src/dates.js';
import {
  normalizeAndValidateFoodCreate,
  normalizeNameWithBrand,
  normalizeServingUnit,
} from '../src/normalize.js';

test('calendar date validation rejects impossible dates', () => {
  assert.equal(isValidCalendarDate('2026-12-29'), true);
  assert.equal(isValidCalendarDate('2024-02-29'), true);
  assert.equal(isValidCalendarDate('2026-02-29'), false);
  assert.equal(isValidCalendarDate('2026-02-30'), false);
  assert.equal(isValidCalendarDate('2026-13-01'), false);
});

test('default-date resolution across DST boundary and 00:30 local time', () => {
  // Spring forward: 2026-03-08 05:30 UTC is 00:30 EST in America/New_York
  assert.equal(getTodayInTimezone('America/New_York', new Date('2026-03-08T05:30:00Z')), '2026-03-08');
  // 2026-03-08 04:30 UTC is 23:30 EST on 2026-03-07 in America/New_York
  assert.equal(getTodayInTimezone('America/New_York', new Date('2026-03-08T04:30:00Z')), '2026-03-07');
  // Fall back: 2026-11-01 05:30 UTC is 00:30 EST (post-DST) on 2026-11-01
  assert.equal(getTodayInTimezone('America/New_York', new Date('2026-11-01T05:30:00Z')), '2026-11-01');
  // Travel date line: 2026-12-29 18:00 UTC is 2026-12-30 03:00 JST in Tokyo
  assert.equal(getTodayInTimezone('Asia/Tokyo', new Date('2026-12-29T18:00:00Z')), '2026-12-30');
});

test('write date bounds allow -730d to +1d relative to principal timezone', () => {
  const now = new Date('2026-12-29T15:00:00Z'); // 10:00 EST
  assert.equal(isDateWithinWriteBounds('2026-12-29', 'America/New_York', now), true);
  assert.equal(isDateWithinWriteBounds('2026-12-30', 'America/New_York', now), true);
  assert.equal(isDateWithinWriteBounds('2026-12-31', 'America/New_York', now), false);
  assert.equal(isDateWithinWriteBounds('2024-12-29', 'America/New_York', now), true);
  assert.equal(isDateWithinWriteBounds('2024-12-28', 'America/New_York', now), false);
});

test('brand strip happens before safe capitalization and preserves mixed case', () => {
  assert.equal(normalizeNameWithBrand('chobani greek yogurt', 'Chobani'), 'Greek yogurt');
  assert.equal(normalizeNameWithBrand('greek yogurt (Chobani)', 'Chobani'), 'Greek yogurt');
  assert.equal(normalizeNameWithBrand('Chobani', 'Chobani'), 'Chobani');
  // Overlapping brand prefix on a different food (no trailing space after brand) stays intact
  assert.equal(normalizeNameWithBrand('Silkwood apple pie', 'Silk'), 'Silkwood apple pie');
  // Mixed-case names like eBay/iPhone keep leading lowercase letter
  assert.equal(normalizeNameWithBrand('eBay promo bar', ''), 'eBay promo bar');
  assert.equal(normalizeNameWithBrand('iPhone snack pack', ''), 'iPhone snack pack');
  assert.equal(normalizeNameWithBrand('  steel  cut oats  ', ''), 'Steel cut oats');
});

test('serving unit punctuation cleanup', () => {
  assert.equal(normalizeServingUnit('fl. oz.'), 'fl oz');
  assert.equal(normalizeServingUnit('tbsp.'), 'tbsp');
  assert.equal(normalizeServingUnit('tsp.'), 'tsp');
  assert.equal(normalizeServingUnit('oz.'), 'oz');
  assert.equal(normalizeServingUnit('g.'), 'g');
  assert.equal(normalizeServingUnit('ml.'), 'ml');
});

test('accept-and-round integers and post-rounding bounds validation', () => {
  const now = new Date('2026-12-29T15:00:00Z');
  const ok = normalizeAndValidateFoodCreate(
    {
      date: '2026-12-29',
      mealType: 'snack',
      name: '  chobani plain yogurt  ',
      brand: 'Chobani',
      servingUnit: 'fl. oz.',
      servingAmount: 0.051,
      calories: 143.6,
      sodiumMg: 65.4,
      proteinG: 12.36,
    },
    'America/New_York',
    now,
  );
  assert.equal(ok.error, undefined);
  assert.equal(ok.data.mealType, 'snacks');
  assert.equal(ok.data.name, 'Plain yogurt');
  assert.equal(ok.data.servingUnit, 'fl oz');
  assert.equal(ok.data.servingAmount, 0.05);
  assert.equal(ok.data.calories, 144);
  assert.equal(ok.data.sodiumMg, 65);
  assert.equal(ok.data.proteinG, 12.4);

  const upperOk = normalizeAndValidateFoodCreate(
    { date: '2026-12-29', mealType: 'lunch', name: 'Big bowl', servingAmount: 1000.004, calories: 200 },
    'America/New_York',
    now,
  );
  assert.equal(upperOk.data.servingAmount, 1000);

  const tooLow = normalizeAndValidateFoodCreate(
    { date: '2026-12-29', mealType: 'lunch', name: 'Tiny', servingAmount: 0.04, calories: 10 },
    'America/New_York',
    now,
  );
  assert.equal(tooLow.error.error, 'out_of_range');

  const negative = normalizeAndValidateFoodCreate(
    { date: '2026-12-29', mealType: 'lunch', name: 'Neg', calories: -1 },
    'America/New_York',
    now,
  );
  assert.equal(negative.error.error, 'invalid_field');

  const nonFinite = normalizeAndValidateFoodCreate(
    { date: '2026-12-29', mealType: 'lunch', name: 'NaN', calories: Number.NaN },
    'America/New_York',
    now,
  );
  assert.equal(nonFinite.error.error, 'invalid_field');
});

test('Phase B weight, exercise, and daily-status validators + -3650d weight backfill bounds', async () => {
  const { execFileSync } = await import('node:child_process');
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const {
    normalizeAndValidateDailyStatusPatch,
    normalizeAndValidateExerciseCreate,
    normalizeAndValidateWeightPut,
  } = await import('../src/normalize.js');
  const { calculateRecommendedBudgetFromProfile } = await import('../src/summary.js');

  const now = new Date('2026-12-29T15:00:00Z');
  assert.equal(isDateWithinWriteBounds('2017-01-01', 'America/New_York', now, 3650), true);
  assert.equal(isDateWithinWriteBounds('2016-12-25', 'America/New_York', now, 3650), false);
  assert.equal(isDateWithinWriteBounds('2026-12-31', 'America/New_York', now, 3650), false);

  const wLbs = normalizeAndValidateWeightPut({ weightLbs: 195.26, note: '  Morning  weigh-in ' });
  assert.deepEqual(wLbs.data, { weightLbs: 195.3, note: 'Morning weigh-in' });

  const wKg = normalizeAndValidateWeightPut({ weightKg: 80 });
  assert.equal(wKg.data.weightLbs, 176.4);
  assert.equal('note' in wKg.data, false);

  assert.equal(normalizeAndValidateWeightPut({}).error.error, 'missing_field');
  assert.equal(normalizeAndValidateWeightPut({ weightLbs: 180, weightKg: 82 }).error.error, 'conflicting_fields');
  assert.equal(normalizeAndValidateWeightPut({ weightLbs: 49.9 }).error.error, 'out_of_range');

  const ex = normalizeAndValidateExerciseCreate(
    { date: '2026-12-29', name: '  morning run ', durationMin: 30.6, caloriesBurned: 312.4 },
    'America/New_York',
    now,
  );
  assert.deepEqual(ex.data, {
    date: '2026-12-29',
    name: 'Morning run',
    category: 'cardio',
    durationMin: 31,
    caloriesBurned: 312,
    intensity: 'moderate',
  });

  const ds = normalizeAndValidateDailyStatusPatch({ isDoneLogging: true, waterDeltaOz: 16.4 });
  assert.deepEqual(ds.data, { isDoneLogging: true, waterDeltaOz: 16 });
  assert.deepEqual(ds.requiredScopes, ['mark_done', 'log_water']);
  assert.equal(normalizeAndValidateDailyStatusPatch({ waterOz: 16, waterDeltaOz: 8 }).error.error, 'conflicting_fields');

  // Cross-runtime parity for calculateRecommendedBudgetFromProfile vs src/utils/calculations.ts
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const profiles = [
    { sex: 'male', age: 40, heightCm: 178, activityLevel: 'light', weeklyPaceLbs: -1.5, w: 195.2 },
    { sex: 'female', age: 35, heightCm: 165, activityLevel: 'moderate', weeklyPaceLbs: -1.0, w: 132.4 },
    { sex: 'other', age: 29, heightCm: 170, activityLevel: 'sedentary', weeklyPaceLbs: -2.0, w: 118.0 },
    { sex: 'male', age: 50, heightCm: 185, activityLevel: 'very_active', weeklyPaceLbs: 0.5, w: 210.0 },
  ];
  const script = `
    import { calculateRecommendedBudget } from './src/utils/calculations.ts';
    const cases = ${JSON.stringify(profiles)};
    console.log(JSON.stringify(cases.map((p) => calculateRecommendedBudget({
      currentWeightLbs: p.w, heightCm: p.heightCm, age: p.age, sex: p.sex,
      activityLevel: p.activityLevel, weeklyPaceLbs: p.weeklyPaceLbs,
    }))));
  `;
  const expected = JSON.parse(
    execFileSync(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', script], {
      cwd: repoRoot,
      encoding: 'utf8',
    }),
  );
  for (let i = 0; i < profiles.length; i += 1) {
    assert.equal(calculateRecommendedBudgetFromProfile(profiles[i], profiles[i].w), expected[i]);
  }
  assert.equal(calculateRecommendedBudgetFromProfile({ sex: 'male' }, 190), null);
});
