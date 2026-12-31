import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createHandler } from '../src/handler.js';
import { COLLECTIONS, LIMITS } from '../src/constants.js';
import { FakeFirestore, FakeTimestamp, createMockReqRes } from './fakeFirestore.js';

function sha(raw) {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

function makeEnv(tokens) {
  return JSON.stringify(
    tokens.map((t) => ({
      id: t.id,
      principal: t.principal || 'tom',
      label: t.label || 'Test Token',
      uid: t.uid || 'uid-tom',
      initials: t.initials || 'TW',
      timezone: t.timezone || 'America/New_York',
      sha256: sha(t.raw),
      scopes: t.scopes,
      active: t.active !== undefined ? t.active : true,
    })),
  );
}

const ALL_SCOPES = [
  'read',
  'log_food',
  'edit_food',
  'manage_custom_foods',
  'log_weight',
  'log_exercise',
  'log_water',
  'mark_done',
];

async function invoke(handler, opts) {
  const { req, res, result } = createMockReqRes(opts);
  await handler(req, res);
  return result();
}

function setup({ nowIso = '2026-12-30T15:00:00Z' } = {}) {
  const db = new FakeFirestore();
  let now = new Date(nowIso);
  const env = makeEnv([
    { id: 'tom-all', raw: 'tok-all', uid: 'uid-tom', scopes: ALL_SCOPES },
    { id: 'tom-read', raw: 'tok-read', uid: 'uid-tom', scopes: ['read'] },
    { id: 'tom-water', raw: 'tok-water', uid: 'uid-tom', scopes: ['read', 'log_water'] },
    { id: 'tom-done', raw: 'tok-done', uid: 'uid-tom', scopes: ['read', 'mark_done'] },
    { id: 'kathy-all', raw: 'tok-kathy', uid: 'uid-kathy', initials: 'KC', scopes: ALL_SCOPES },
  ]);
  const handler = createHandler({
    db,
    Timestamp: FakeTimestamp,
    getTokenEnv: () => env,
    nowFn: () => now,
    logger: { error: () => {}, warn: () => {} },
  });
  return { db, handler, setNow: (iso) => { now = new Date(iso); } };
}

test('PUT /weight/:date CRUD, kg conversion, no-op, If-Match, profile sync, and historical backfill', async () => {
  const { db, handler } = setup();
  db.seed(COLLECTIONS.PROFILES, 'uid-tom', {
    ownerId: 'uid-tom',
    sex: 'male',
    age: 40,
    heightCm: 178,
    activityLevel: 'light',
    weeklyPaceLbs: -1.5,
    currentWeightLbs: 200.0,
    dailyCalorieBudget: 1742,
    customBudgetOverride: false,
    dailyWaterGoalOz: 80,
  });

  // Forbidden without log_weight
  const forb = await invoke(handler, {
    method: 'PUT',
    url: '/weight/2026-12-29',
    headers: { authorization: 'Bearer tok-read', 'content-type': 'application/json' },
    body: { weightLbs: 195.0 },
  });
  assert.equal(forb.status, 403);
  assert.deepEqual(forb.json.requiredScopes, ['log_weight']);

  // Unsupported method DELETE -> 405
  const del = await invoke(handler, {
    method: 'DELETE',
    url: '/weight/2026-12-29',
    headers: { authorization: 'Bearer tok-all' },
  });
  assert.equal(del.status, 405);
  assert.equal(del.headers.allow, 'PUT');

  // If-Match on missing doc -> 409 currentVersion: 0
  const missingIfMatch = await invoke(handler, {
    method: 'PUT',
    url: '/weight/2026-12-29',
    headers: { authorization: 'Bearer tok-all', 'content-type': 'application/json', 'if-match': '1' },
    body: { weightLbs: 195.0 },
  });
  assert.equal(missingIfMatch.status, 409);
  assert.equal(missingIfMatch.json.currentVersion, 0);

  // Create latest weigh-in -> 201 and updates profile currentWeightLbs + recalculated budget
  const created = await invoke(handler, {
    method: 'PUT',
    url: '/weight/2026-12-29',
    headers: { authorization: 'Bearer tok-all', 'content-type': 'application/json' },
    body: { weightLbs: 192.4, note: 'Morning' },
  });
  assert.equal(created.status, 201);
  assert.equal(created.json.item.id, 'uid-tom_2026-12-29');
  assert.equal(created.json.item.source, 'muse');
  assert.equal(created.json.item.version, 1);
  assert.equal(created.json.profileUpdated, true);
  const profileAfter = db.getDocData(COLLECTIONS.PROFILES, 'uid-tom');
  assert.equal(profileAfter.currentWeightLbs, 192.4);
  assert.notEqual(profileAfter.dailyCalorieBudget, 1742);

  // No-op repeat PUT (omitting note preserves existing note, skips audit/version/quota)
  const auditCountBefore = db.listDocs(COLLECTIONS.AUDIT_LOG).length;
  const noop = await invoke(handler, {
    method: 'PUT',
    url: '/weight/2026-12-29',
    headers: { authorization: 'Bearer tok-all', 'content-type': 'application/json' },
    body: { weightLbs: 192.4 },
  });
  assert.equal(noop.status, 200);
  assert.equal(noop.json.item.version, 1);
  assert.equal(noop.json.item.note, 'Morning');
  assert.equal(noop.json.profileUpdated, false);
  assert.equal(db.listDocs(COLLECTIONS.AUDIT_LOG).length, auditCountBefore);
  assert.equal(db.listDocs(COLLECTIONS.RATE_LIMITS)[0].count, 1);

  // Historical backfill (>730d, <=3650d) using weightKg -> does NOT overwrite newer profile weight
  const backfill = await invoke(handler, {
    method: 'PUT',
    url: '/weight/2021-06-15',
    headers: { authorization: 'Bearer tok-all', 'content-type': 'application/json' },
    body: { weightKg: 95 },
  });
  assert.equal(backfill.status, 201);
  assert.equal(backfill.json.item.weightLbs, 209.4);
  assert.equal(backfill.json.profileUpdated, false);
  assert.equal(db.getDocData(COLLECTIONS.PROFILES, 'uid-tom').currentWeightLbs, 192.4);

  // Real update with matching If-Match -> 200, version 2, diff-only audit
  const updated = await invoke(handler, {
    method: 'PUT',
    url: '/weight/2026-12-29',
    headers: { authorization: 'Bearer tok-all', 'content-type': 'application/json', 'if-match': '1' },
    body: { weightLbs: 191.8 },
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.json.item.version, 2);
  assert.equal(updated.json.item.note, 'Morning');
  assert.equal(updated.json.profileUpdated, true);
  const lastAudit = db.listDocs(COLLECTIONS.AUDIT_LOG).find((a) => a.action === 'weight.update');
  assert.deepEqual(lastAudit.changedFields, ['weightLbs']);
  assert.deepEqual(lastAudit.before, { weightLbs: 192.4 });
  assert.deepEqual(lastAudit.after, { weightLbs: 191.8 });

  // Stale If-Match -> 409
  const stale = await invoke(handler, {
    method: 'PUT',
    url: '/weight/2026-12-29',
    headers: { authorization: 'Bearer tok-all', 'content-type': 'application/json', 'if-match': '1' },
    body: { weightLbs: 190.0 },
  });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.currentVersion, 2);

  // customBudgetOverride: true preserves manual budget on latest weigh-in
  db.seed(COLLECTIONS.PROFILES, 'uid-tom', {
    ...db.getDocData(COLLECTIONS.PROFILES, 'uid-tom'),
    customBudgetOverride: true,
    dailyCalorieBudget: 2100,
  });
  const customUpd = await invoke(handler, {
    method: 'PUT',
    url: '/weight/2026-12-30',
    headers: { authorization: 'Bearer tok-all', 'content-type': 'application/json' },
    body: { weightLbs: 191.0 },
  });
  assert.equal(customUpd.status, 201);
  assert.equal(customUpd.json.profileUpdated, true);
  assert.equal(db.getDocData(COLLECTIONS.PROFILES, 'uid-tom').currentWeightLbs, 191.0);
  assert.equal(db.getDocData(COLLECTIONS.PROFILES, 'uid-tom').dailyCalorieBudget, 2100);

  // GET /weight isolates Kathy and sorts DESC with truncation
  await invoke(handler, {
    method: 'PUT',
    url: '/weight/2026-12-30',
    headers: { authorization: 'Bearer tok-kathy', 'content-type': 'application/json' },
    body: { weightLbs: 140.0 },
  });
  const listAll = await invoke(handler, {
    method: 'GET',
    url: '/weight?from=2021-01-01&to=2026-12-31&limit=2',
    headers: { authorization: 'Bearer tok-read' },
  });
  assert.equal(listAll.status, 200);
  assert.equal(listAll.json.count, 2);
  assert.equal(listAll.json.truncated, true);
  assert.deepEqual(
    listAll.json.items.map((i) => i.date),
    ['2026-12-30', '2026-12-29'],
  );
  assert.ok(listAll.json.items.every((i) => i.ownerId === 'uid-tom'));
});

test('POST/PATCH/GET /exercise supports idempotency, replay after delete, If-Match, cross-user 404, and summary integration', async () => {
  const { db, handler } = setup();

  const payload = {
    date: '2026-12-30',
    name: 'Morning Run',
    category: 'cardio',
    durationMin: 35,
    caloriesBurned: 380,
    intensity: 'vigorous',
  };

  // Concurrent identical POSTs -> one 201, one 200 replayed
  const [r1, r2] = await Promise.all([
    invoke(handler, {
      method: 'POST',
      url: '/exercise',
      headers: {
        authorization: 'Bearer tok-all',
        'content-type': 'application/json',
        'idempotency-key': 'ex-run-20261230-0001',
      },
      body: payload,
    }),
    invoke(handler, {
      method: 'POST',
      url: '/exercise',
      headers: {
        authorization: 'Bearer tok-all',
        'content-type': 'application/json',
        'idempotency-key': 'ex-run-20261230-0001',
      },
      body: payload,
    }),
  ]);
  const statuses = [r1.status, r2.status].sort();
  assert.deepEqual(statuses, [200, 201]);
  const createdItem = (r1.status === 201 ? r1 : r2).json.item;
  assert.equal(createdItem.source, 'muse');
  assert.equal(createdItem.version, 1);

  // Mismatch payload with same Idempotency-Key -> 409
  const conflict = await invoke(handler, {
    method: 'POST',
    url: '/exercise',
    headers: {
      authorization: 'Bearer tok-all',
      'content-type': 'application/json',
      'idempotency-key': 'ex-run-20261230-0001',
    },
    body: { ...payload, caloriesBurned: 500 },
  });
  assert.equal(conflict.status, 409);

  // PATCH with cross-user token -> 404
  const cross = await invoke(handler, {
    method: 'PATCH',
    url: `/exercise/${createdItem.id}`,
    headers: { authorization: 'Bearer tok-kathy', 'content-type': 'application/json' },
    body: { caloriesBurned: 100 },
  });
  assert.equal(cross.status, 404);

  // No-op PATCH skips audit/version
  const noop = await invoke(handler, {
    method: 'PATCH',
    url: `/exercise/${createdItem.id}`,
    headers: { authorization: 'Bearer tok-all', 'content-type': 'application/json', 'if-match': '1' },
    body: { caloriesBurned: 380 },
  });
  assert.equal(noop.status, 200);
  assert.equal(noop.json.item.version, 1);

  // Real PATCH updates caloriesBurned -> version 2
  const patched = await invoke(handler, {
    method: 'PATCH',
    url: `/exercise/${createdItem.id}`,
    headers: { authorization: 'Bearer tok-all', 'content-type': 'application/json', 'if-match': '1' },
    body: { caloriesBurned: 410 },
  });
  assert.equal(patched.status, 200);
  assert.equal(patched.json.item.version, 2);

  // DELETE -> 405
  const del = await invoke(handler, {
    method: 'DELETE',
    url: `/exercise/${createdItem.id}`,
    headers: { authorization: 'Bearer tok-all' },
  });
  assert.equal(del.status, 405);
  assert.equal(del.headers.allow, 'PATCH');

  // Replay after external delete returns replayedDeleted: true
  db.deleteDoc(COLLECTIONS.EXERCISE_ENTRIES, createdItem.id);
  const replayedDeleted = await invoke(handler, {
    method: 'POST',
    url: '/exercise',
    headers: {
      authorization: 'Bearer tok-all',
      'content-type': 'application/json',
      'idempotency-key': 'ex-run-20261230-0001',
    },
    body: payload,
  });
  assert.equal(replayedDeleted.status, 200);
  assert.equal(replayedDeleted.json.replayedDeleted, true);

  // Add two fresh exercises for GET filtering and GET /summary reflection
  await invoke(handler, {
    method: 'POST',
    url: '/exercise',
    headers: {
      authorization: 'Bearer tok-all',
      'content-type': 'application/json',
      'idempotency-key': 'ex-lift-20261230-0002',
    },
    body: { date: '2026-12-30', name: 'Weights', category: 'strength', durationMin: 40, caloriesBurned: 220 },
  });
  await invoke(handler, {
    method: 'POST',
    url: '/exercise',
    headers: {
      authorization: 'Bearer tok-all',
      'content-type': 'application/json',
      'idempotency-key': 'ex-walk-20261229-0003',
    },
    body: { date: '2026-12-29', name: 'Walk', category: 'cardio', durationMin: 30, caloriesBurned: 150 },
  });

  const filtered = await invoke(handler, {
    method: 'GET',
    url: '/exercise?days=2&category=cardio&limit=1',
    headers: { authorization: 'Bearer tok-read' },
  });
  assert.equal(filtered.status, 200);
  assert.equal(filtered.json.count, 1);
  assert.equal(filtered.json.items[0].name, 'Walk');

  const summary = await invoke(handler, {
    method: 'GET',
    url: '/summary?date=2026-12-30',
    headers: { authorization: 'Bearer tok-read' },
  });
  assert.equal(summary.status, 200);
  assert.equal(summary.json.budget.exerciseCaloriesBurned, 220);
});

test('PATCH /daily-status/:date enforces independent scopes, atomic waterDeltaOz clamping, no-op, and If-Match', async () => {
  const { db, handler } = setup();
  db.seed(COLLECTIONS.PROFILES, 'uid-tom', {
    ownerId: 'uid-tom',
    dailyWaterGoalOz: 80,
  });

  // Read-only -> 403 probe guard
  const readOnly = await invoke(handler, {
    method: 'PATCH',
    url: '/daily-status/2026-12-30',
    headers: { authorization: 'Bearer tok-read', 'content-type': 'application/json' },
    body: { waterDeltaOz: 8 },
  });
  assert.equal(readOnly.status, 403);
  assert.deepEqual(readOnly.json.requiredScopes, ['log_water', 'mark_done']);

  // Water-only token cannot mark_done
  const badDone = await invoke(handler, {
    method: 'PATCH',
    url: '/daily-status/2026-12-30',
    headers: { authorization: 'Bearer tok-water', 'content-type': 'application/json' },
    body: { isDoneLogging: true },
  });
  assert.equal(badDone.status, 403);
  assert.deepEqual(badDone.json.requiredScopes, ['mark_done']);

  // Done-only token cannot log_water
  const badWater = await invoke(handler, {
    method: 'PATCH',
    url: '/daily-status/2026-12-30',
    headers: { authorization: 'Bearer tok-done', 'content-type': 'application/json' },
    body: { waterOz: 16 },
  });
  assert.equal(badWater.status, 403);
  assert.deepEqual(badWater.json.requiredScopes, ['log_water']);

  // Create with waterDeltaOz uses profile dailyWaterGoalOz (80)
  const created = await invoke(handler, {
    method: 'PATCH',
    url: '/daily-status/2026-12-30',
    headers: { authorization: 'Bearer tok-water', 'content-type': 'application/json' },
    body: { waterDeltaOz: 16 },
  });
  assert.equal(created.status, 201);
  assert.equal(created.json.item.waterOz, 16);
  assert.equal(created.json.item.waterGoalOz, 80);
  assert.equal(created.json.item.version, 1);

  // Add waterDeltaOz again atomically and verify clamp at 500
  const added = await invoke(handler, {
    method: 'PATCH',
    url: '/daily-status/2026-12-30',
    headers: { authorization: 'Bearer tok-water', 'content-type': 'application/json', 'if-match': '1' },
    body: { waterDeltaOz: 500 },
  });
  assert.equal(added.status, 200);
  assert.equal(added.json.item.waterOz, 500);
  assert.equal(added.json.item.version, 2);

  // Clamp at 0 on negative delta
  const clampedLow = await invoke(handler, {
    method: 'PATCH',
    url: '/daily-status/2026-12-30',
    headers: { authorization: 'Bearer tok-water', 'content-type': 'application/json', 'if-match': '2' },
    body: { waterDeltaOz: -500 },
  });
  assert.equal(clampedLow.status, 200);
  assert.equal(clampedLow.json.item.waterOz, 0);
  assert.equal(clampedLow.json.item.version, 3);

  // Mark done -> version 4
  const done = await invoke(handler, {
    method: 'PATCH',
    url: '/daily-status/2026-12-30',
    headers: { authorization: 'Bearer tok-done', 'content-type': 'application/json', 'if-match': '3' },
    body: { isDoneLogging: true },
  });
  assert.equal(done.status, 200);
  assert.equal(done.json.item.isDoneLogging, true);
  assert.equal(done.json.item.version, 4);

  // No-op skips audit/version
  const auditBefore = db.listDocs(COLLECTIONS.AUDIT_LOG).length;
  const noop = await invoke(handler, {
    method: 'PATCH',
    url: '/daily-status/2026-12-30',
    headers: { authorization: 'Bearer tok-done', 'content-type': 'application/json' },
    body: { isDoneLogging: true },
  });
  assert.equal(noop.status, 200);
  assert.equal(noop.json.item.version, 4);
  assert.equal(db.listDocs(COLLECTIONS.AUDIT_LOG).length, auditBefore);

  // Stale If-Match -> 409
  const stale = await invoke(handler, {
    method: 'PATCH',
    url: '/daily-status/2026-12-30',
    headers: { authorization: 'Bearer tok-water', 'content-type': 'application/json', 'if-match': '3' },
    body: { waterOz: 24 },
  });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.currentVersion, 4);

  // Set exact waterOz and verify GET /summary
  const setExact = await invoke(handler, {
    method: 'PATCH',
    url: '/daily-status/2026-12-30',
    headers: { authorization: 'Bearer tok-water', 'content-type': 'application/json' },
    body: { waterOz: 48 },
  });
  assert.equal(setExact.status, 200);

  const summary = await invoke(handler, {
    method: 'GET',
    url: '/summary?date=2026-12-30',
    headers: { authorization: 'Bearer tok-read' },
  });
  assert.equal(summary.status, 200);
  assert.equal(summary.json.dailyStatus.isDoneLogging, true);
  assert.equal(summary.json.dailyStatus.waterOz, 48);
  assert.equal(summary.json.dailyStatus.waterGoalOz, 80);
  assert.ok(LIMITS.WEIGHT_WRITE_PAST_DAYS_MAX === 3650);
});
