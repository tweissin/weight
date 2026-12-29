import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildDailySummary } from '../src/summary.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const fixturesPath = path.join(repoRoot, 'shared/summary-golden-fixtures.json');
const fixtures = JSON.parse(fs.readFileSync(fixturesPath, 'utf8'));

test('GET /summary matches src/utils/calculations.ts computeDailySummary on all golden fixtures', () => {
  const script = `
    import fs from 'node:fs';
    import { computeDailySummary } from './src/utils/calculations.ts';
    import { DEFAULT_PROFILE } from './src/types.ts';
    const fixtures = JSON.parse(fs.readFileSync('./shared/summary-golden-fixtures.json', 'utf8'));
    const out = fixtures.map((f) => computeDailySummary({
      date: f.date,
      profile: f.hasSavedProfile ? f.profile : DEFAULT_PROFILE,
      hasSavedProfile: f.hasSavedProfile,
      foodEntries: f.foodEntries,
      exerciseEntries: f.exerciseEntries,
      dailyStatus: f.dailyStatus,
    }));
    console.log(JSON.stringify(out));
  `;

  // Node 22 supports --experimental-strip-types directly for clean TS parity verification.
  const rawOut = execFileSync(
    process.execPath,
    ['--experimental-strip-types', '--input-type=module', '-e', script],
    { cwd: repoRoot, encoding: 'utf8' },
  );
  const webSummaries = JSON.parse(rawOut);

  for (let i = 0; i < fixtures.length; i += 1) {
    const f = fixtures[i];
    const { summary } = buildDailySummary({
      date: f.date,
      profileData: f.profile,
      hasSavedProfile: f.hasSavedProfile,
      foodEntries: f.foodEntries,
      exerciseEntries: f.exerciseEntries,
      dailyStatusData: f.dailyStatus,
    });
    assert.deepEqual(summary, webSummaries[i], `Parity mismatch on fixture: ${f.name}`);
  }
});
