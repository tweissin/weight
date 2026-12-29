import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { COLLECTIONS, LIMITS } from '../src/constants.js';
import { createHandler } from '../src/handler.js';
import { createInMemoryLimiter } from '../src/rateLimit.js';
import { createMockReqRes, FakeFirestore, FakeTimestamp } from './fakeFirestore.js';

function sha(raw) {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

const TOM_TOKEN = 'tom-raw-secret-token-for-unit-tests-1';
const KATHY_TOKEN = 'kathy-raw-secret-token-for-unit-tests-2';
const READ_ONLY_TOKEN = 'readonly-raw-secret-token-for-tests-3';

function tokenConfig() {
  return JSON.stringify([
    {
      id: 'tom-1',
      principal: 'tom',
      label: "Tom's Muse",
      uid: 'uid-tom',
      initials: 'TW',
      timezone: 'America/New_York',
      sha256: sha(TOM_TOKEN),
      scopes: ['read', 'log_food', 'edit_food', 'manage_custom_foods'],
      active: true,
    },
    {
      id: 'kathy-1',
      principal: 'kathy',
      label: "Kathy's Muse",
      uid: 'uid-kathy',
      initials: 'KC',
      timezone: 'America/New_York',
      sha256: sha(KATHY_TOKEN),
      scopes: ['read', 'log_food', 'edit_food', 'manage_custom_foods'],
      active: true,
    },
    {
      id: 'ro-1',
      principal: 'tom-ro',
      label: 'Read Only',
      uid: 'uid-tom',
      initials: 'TW',
      timezone: 'America/New_York',
      sha256: sha(READ_ONLY_TOKEN),
      scopes: ['read'],
      active: true,
    },
  ]);
}

function makeEnv(startIso = '2026-12-29T16:00:00Z') {
  const db = new FakeFirestore();
  let now = new Date(startIso);
  const limiter = createInMemoryLimiter();
  const handler = createHandler({
    db,
    Timestamp: FakeTimestamp,
    getTokenEnv: () => tokenConfig(),
    nowFn: () => now,
    limiter,
    logger: { error() {}, warn() {}, log() {} },
  });

  async function call(opts) {
    const { req, res, result } = createMockReqRes(opts);
    await handler(req, res);
    return result();
  }

  return { db, handler, call, setNow: (iso) => { now = new Date(iso); }, getNow: () => now };
}

test('fail-closed secret returns 500 without leaking config', async () => {
  const db = new FakeFirestore();
  const logged = [];
  const handler = createHandler({
    db,
    Timestamp: FakeTimestamp,
    getTokenEnv: () => '{bad-secret-value',
    logger: { error: (m) => logged.push(m), warn() {}, log() {} },
  });
  const { req, res, result } = createMockReqRes({
    method: 'GET',
    url: '/summary',
    headers: { authorization: `Bearer ${TOM_TOKEN}` },
  });
  await handler(req, res);
  const r = result();
  assert.equal(r.status, 500);
  assert.equal(r.json.error, 'server_misconfigured');
  assert.equal(logged.some((m) => m.includes('bad-secret-value')), false);
});

test('auth, scopes, method guards, content-type, and body size guards', async () => {
  const { call } = makeEnv();

  let r = await call({ method: 'GET', url: '/summary' });
  assert.equal(r.status, 401);
  assert.equal(r.headers['cache-control'], 'no-store');

  r = await call({
    method: 'POST',
    url: '/foods',
    headers: { authorization: `Bearer ${READ_ONLY_TOKEN}`, 'content-type': 'application/json', 'idempotency-key': 'uuid-0001' },
    body: { date: '2026-12-29', mealType: 'lunch', name: 'Soup', calories: 200 },
  });
  assert.equal(r.status, 403);
  assert.deepEqual(r.json.requiredScopes, ['log_food']);

  r = await call({
    method: 'DELETE',
    url: '/foods/abc123',
    headers: { authorization: `Bearer ${TOM_TOKEN}` },
  });
  assert.equal(r.status, 405);
  assert.equal(r.headers.allow, 'PATCH');

  r = await call({
    method: 'POST',
    url: '/foods',
    headers: { authorization: `Bearer ${TOM_TOKEN}`, 'content-type': 'text/plain', 'idempotency-key': 'uuid-0002' },
    rawBody: Buffer.from('{}'),
  });
  assert.equal(r.status, 415);

  r = await call({
    method: 'POST',
    url: '/foods',
    headers: { authorization: `Bearer ${TOM_TOKEN}`, 'content-type': 'application/json', 'idempotency-key': 'uuid-0003' },
    rawBody: Buffer.from('{"a":"' + 'x'.repeat(LIMITS.MAX_BODY_BYTES + 10) + '"}'),
  });
  assert.equal(r.status, 413);
});

test('concurrent identical POSTs: one creates 201, one replays 200; mismatch returns 409', async () => {
  const { call, db } = makeEnv();
  const payload = { date: '2026-12-29', mealType: 'breakfast', name: 'Two eggs', servingAmount: 2, servingUnit: 'egg', calories: 144, proteinG: 12.6 };
  const headers = {
    authorization: `Bearer ${TOM_TOKEN}`,
    'content-type': 'application/json',
    'idempotency-key': '11111111-2222-4333-8444-555555555555',
  };

  const [r1, r2] = await Promise.all([
    call({ method: 'POST', url: '/foods', headers, body: payload }),
    call({ method: 'POST', url: '/foods', headers, body: payload }),
  ]);

  const statuses = [r1.status, r2.status].sort();
  assert.deepEqual(statuses, [200, 201]);
  const replayed = r1.status === 200 ? r1 : r2;
  assert.equal(replayed.headers['idempotency-replayed'], 'true');
  assert.equal(replayed.json.replayedDeleted, false);
  assert.equal(db.listDocs(COLLECTIONS.FOOD_ENTRIES).length, 1);
  assert.equal(db.listDocs(COLLECTIONS.AUDIT_LOG).length, 1);

  // Verify audit log uses native Timestamp objects (FakeTimestamp)
  const auditDoc = db.listDocs(COLLECTIONS.AUDIT_LOG)[0];
  assert.ok(auditDoc.timestamp instanceof FakeTimestamp);
  assert.ok(auditDoc.expiresAt instanceof FakeTimestamp);
  assert.equal(auditDoc.action, 'food.create');
  assert.equal(auditDoc.before, null);

  // Payload mismatch with same key -> 409
  const conflict = await call({
    method: 'POST',
    url: '/foods',
    headers,
    body: { ...payload, calories: 250 },
  });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.json.error, 'idempotency_key_conflict');
});

test('replay after external delete returns replayedDeleted: true; expired idempotency creates fresh doc', async () => {
  const { call, db, setNow } = makeEnv('2026-12-29T16:00:00Z');
  const headers = {
    authorization: `Bearer ${TOM_TOKEN}`,
    'content-type': 'application/json',
    'idempotency-key': 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
  };
  const body = { date: '2026-12-29', mealType: 'snacks', name: 'Apple', calories: 95 };

  const created = await call({ method: 'POST', url: '/foods', headers, body });
  assert.equal(created.status, 201);
  const docId = created.json.item.id;
  assert.equal(created.json.item.source, 'muse');
  assert.equal(created.json.item.version, 1);

  // External delete in PWA
  db.deleteDoc(COLLECTIONS.FOOD_ENTRIES, docId);
  const replayed = await call({ method: 'POST', url: '/foods', headers, body });
  assert.equal(replayed.status, 200);
  assert.equal(replayed.headers['idempotency-replayed'], 'true');
  assert.equal(replayed.json.replayedDeleted, true);
  assert.equal(replayed.json.item.id, docId);

  // Advance past 24h TTL while keeping the stale idempotency record in DB
  setNow('2026-12-30T17:00:00Z');
  const fresh = await call({
    method: 'POST',
    url: '/foods',
    headers,
    body: { ...body, date: '2026-12-30' },
  });
  assert.equal(fresh.status, 201);
  assert.notEqual(fresh.json.item.id, docId);
});

test('concurrent PATCH with same If-Match: one wins, one 409; web version bump race; no-op skips audit/quota', async () => {
  const { call, db } = makeEnv();
  const created = await call({
    method: 'POST',
    url: '/foods',
    headers: {
      authorization: `Bearer ${TOM_TOKEN}`,
      'content-type': 'application/json',
      'idempotency-key': 'patch-test-key-0001',
    },
    body: { date: '2026-12-29', mealType: 'lunch', name: 'Chicken salad', calories: 420, proteinG: 35 },
  });
  const docId = created.json.item.id;

  // Concurrent PATCHes with If-Match: 1
  const [p1, p2] = await Promise.all([
    call({
      method: 'PATCH',
      url: `/foods/${docId}`,
      headers: { authorization: `Bearer ${TOM_TOKEN}`, 'content-type': 'application/json', 'if-match': '1' },
      body: { calories: 450 },
    }),
    call({
      method: 'PATCH',
      url: `/foods/${docId}`,
      headers: { authorization: `Bearer ${TOM_TOKEN}`, 'content-type': 'application/json', 'if-match': '"1"' },
      body: { calories: 480 },
    }),
  ]);
  assert.deepEqual([p1.status, p2.status].sort(), [200, 409]);

  const winner = p1.status === 200 ? p1 : p2;
  assert.equal(winner.json.item.version, 2);

  // Verify audit log update stores changed fields only
  const updateAudit = db.listDocs(COLLECTIONS.AUDIT_LOG).find((a) => a.action === 'food.update');
  assert.deepEqual(updateAudit.changedFields, ['calories']);
  assert.deepEqual(updateAudit.before, { calories: 420 });
  assert.deepEqual(updateAudit.after, { calories: winner.json.item.calories });

  // No-op PATCH does not bump version, write audit log, or increment durable write quota
  const auditCountBefore = db.listDocs(COLLECTIONS.AUDIT_LOG).length;
  const noop = await call({
    method: 'PATCH',
    url: `/foods/${docId}`,
    headers: { authorization: `Bearer ${TOM_TOKEN}`, 'content-type': 'application/json', 'if-match': '2' },
    body: { calories: winner.json.item.calories },
  });
  assert.equal(noop.status, 200);
  assert.equal(noop.json.item.version, 2);
  assert.equal(db.listDocs(COLLECTIONS.AUDIT_LOG).length, auditCountBefore);

  // Simulate web-app edit bumping version to 3
  const raw = db.getDocData(COLLECTIONS.FOOD_ENTRIES, docId);
  db.seed(COLLECTIONS.FOOD_ENTRIES, docId, { ...raw, version: 3, proteinG: 40 });

  // Stale Muse PATCH with If-Match: 2 -> 409
  const stale = await call({
    method: 'PATCH',
    url: `/foods/${docId}`,
    headers: { authorization: `Bearer ${TOM_TOKEN}`, 'content-type': 'application/json', 'if-match': '2' },
    body: { proteinG: 30 },
  });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.currentVersion, 3);

  // Cross-user access -> 404
  const crossUser = await call({
    method: 'PATCH',
    url: `/foods/${docId}`,
    headers: { authorization: `Bearer ${KATHY_TOKEN}`, 'content-type': 'application/json', 'if-match': '3' },
    body: { calories: 100 },
  });
  assert.equal(crossUser.status, 404);
});

test('custom foods CRUD and deterministic sorting + truncated flag on GET /foods and /custom-foods', async () => {
  const { call, db } = makeEnv();

  // Seed 3 custom foods for Tom + 1 for Kathy
  const c1 = await call({
    method: 'POST',
    url: '/custom-foods',
    headers: { authorization: `Bearer ${TOM_TOKEN}`, 'content-type': 'application/json', 'idempotency-key': 'cf-key-00001' },
    body: { name: 'Alpha Oats', category: 'breakfast', calories: 150, isFavorite: false },
  });
  assert.equal(c1.status, 201);
  await call({
    method: 'POST',
    url: '/custom-foods',
    headers: { authorization: `Bearer ${TOM_TOKEN}`, 'content-type': 'application/json', 'idempotency-key': 'cf-key-00002' },
    body: { name: 'Zebra Shake', category: 'beverages', calories: 160, isFavorite: true },
  });
  await call({
    method: 'POST',
    url: '/custom-foods',
    headers: { authorization: `Bearer ${KATHY_TOKEN}`, 'content-type': 'application/json', 'idempotency-key': 'cf-key-00003' },
    body: { name: 'Kathy Secret', category: 'snacks', calories: 90, isFavorite: true },
  });

  // Patch custom food
  const patchedCf = await call({
    method: 'PATCH',
    url: `/custom-foods/${c1.json.item.id}`,
    headers: { authorization: `Bearer ${TOM_TOKEN}`, 'content-type': 'application/json', 'if-match': '1' },
    body: { isFavorite: true, calories: 155 },
  });
  assert.equal(patchedCf.status, 200);
  assert.equal(patchedCf.json.item.version, 2);

  // Truncated=true with limit=1
  const cfList = await call({
    method: 'GET',
    url: '/custom-foods?limit=1',
    headers: { authorization: `Bearer ${TOM_TOKEN}` },
  });
  assert.equal(cfList.status, 200);
  assert.equal(cfList.json.count, 1);
  assert.equal(cfList.json.truncated, true);
  assert.equal(cfList.json.items[0].name, 'Alpha Oats');

  // Seed foods across dates/meals and verify deterministic sort + truncated
  db.seed(COLLECTIONS.FOOD_ENTRIES, 'f1', { ownerId: 'uid-tom', date: '2026-12-28', mealType: 'dinner', name: 'Steak', calories: 500, createdAt: FakeTimestamp.fromMillis(1000) });
  db.seed(COLLECTIONS.FOOD_ENTRIES, 'f2', { ownerId: 'uid-tom', date: '2026-12-29', mealType: 'dinner', name: 'Pasta', calories: 600, createdAt: FakeTimestamp.fromMillis(3000) });
  db.seed(COLLECTIONS.FOOD_ENTRIES, 'f3', { ownerId: 'uid-tom', date: '2026-12-29', mealType: 'breakfast', name: 'Eggs', calories: 144, createdAt: FakeTimestamp.fromMillis(2000) });

  const foodsRes = await call({
    method: 'GET',
    url: '/foods?from=2026-12-28&to=2026-12-29&limit=2',
    headers: { authorization: `Bearer ${TOM_TOKEN}` },
  });
  assert.equal(foodsRes.status, 200);
  assert.equal(foodsRes.json.truncated, true);
  assert.deepEqual(foodsRes.json.items.map((i) => i.name), ['Eggs', 'Pasta']);
});

test('rate-limit boundary: 30th write succeeds, 31st returns 429 with Retry-After; replays and errors skip durable quota', async () => {
  const { call } = makeEnv('2026-12-29T16:00:15Z');
  const headersBase = { authorization: `Bearer ${TOM_TOKEN}`, 'content-type': 'application/json' };

  for (let i = 1; i <= 30; i += 1) {
    const r = await call({
      method: 'POST',
      url: '/foods',
      headers: { ...headersBase, 'idempotency-key': `rl-key-${String(i).padStart(4, '0')}` },
      body: { date: '2026-12-29', mealType: 'snacks', name: `Item ${i}`, calories: 10 },
    });
    assert.equal(r.status, 201, `Write ${i} should succeed`);
  }

  // Replaying key #1 does NOT consume durable write quota
  const replay = await call({
    method: 'POST',
    url: '/foods',
    headers: { ...headersBase, 'idempotency-key': 'rl-key-0001' },
    body: { date: '2026-12-29', mealType: 'snacks', name: 'Item 1', calories: 10 },
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.headers['idempotency-replayed'], 'true');

  // Validation error does NOT trigger 429
  const bad = await call({
    method: 'POST',
    url: '/foods',
    headers: { ...headersBase, 'idempotency-key': 'rl-bad-0001' },
    body: { date: '2026-12-29', mealType: 'snacks', name: 'Bad', calories: -5 },
  });
  assert.equal(bad.status, 400);

  // 31st real write in same UTC minute -> 429 with Retry-After >= 1
  const blocked = await call({
    method: 'POST',
    url: '/foods',
    headers: { ...headersBase, 'idempotency-key': 'rl-key-0031' },
    body: { date: '2026-12-29', mealType: 'snacks', name: 'Item 31', calories: 10 },
  });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.json.error, 'rate_limit_exceeded');
  assert.ok(Number(blocked.headers['retry-after']) >= 1);
  assert.ok(Number(blocked.headers['retry-after']) <= 60);
});

test('GET /summary sums >200 entries without truncation and handles malformed profile fields safely', async () => {
  const { call, db } = makeEnv();
  db.seed(COLLECTIONS.PROFILES, 'uid-tom', {
    dailyCalorieBudget: 'bad-value',
    addExerciseBonus: true,
    proteinGoalG: 100,
  });
  for (let i = 0; i < 250; i += 1) {
    db.seed(COLLECTIONS.FOOD_ENTRIES, `bulk_${i}`, {
      ownerId: 'uid-tom',
      date: '2026-12-29',
      mealType: 'snacks',
      name: `Mini ${i}`,
      calories: 5,
      proteinG: 0.2,
      carbsG: 0,
      fatG: 0,
      satFatG: 0,
      sodiumMg: 2,
      fiberG: 0,
    });
  }
  const r = await call({
    method: 'GET',
    url: '/summary?date=2026-12-29',
    headers: { authorization: `Bearer ${TOM_TOKEN}` },
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.budget.dailyCalorieBudget, 1758); // fallback default
  assert.equal(r.json.nutrients.targets.proteinGoalG, 100); // preserved valid field
  assert.equal(r.json.budget.foodCalories, 1250); // 250 * 5, never truncated at 200
  assert.equal(r.json.meals.snacks.count, 250);
});
