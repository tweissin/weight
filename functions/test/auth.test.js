import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { authenticateBearer, getMissingScopes, loadAndValidateTokens } from '../src/auth.js';

function sha(raw) {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

function makeRecord(overrides = {}) {
  return {
    id: 'tom-muse-weight-2026-12',
    principal: 'tom',
    label: "Tom's Muse",
    uid: 'uid-tom-123',
    initials: 'TW',
    timezone: 'America/New_York',
    sha256: sha('valid-raw-token-1'),
    scopes: ['read', 'log_food', 'edit_food', 'manage_custom_foods'],
    active: true,
    ...overrides,
  };
}

test('loadAndValidateTokens accepts valid Phase A and Phase A+B records', () => {
  const recsA = loadAndValidateTokens(JSON.stringify([makeRecord()]));
  assert.equal(recsA.length, 1);
  assert.equal(recsA[0].uid, 'uid-tom-123');

  const recsB = loadAndValidateTokens(
    JSON.stringify([
      makeRecord({
        id: 'tom-phase-b',
        scopes: [
          'read',
          'log_food',
          'edit_food',
          'manage_custom_foods',
          'log_weight',
          'log_exercise',
          'log_water',
          'mark_done',
        ],
      }),
    ]),
  );
  assert.equal(recsB[0].scopes.length, 8);
});

test('loadAndValidateTokens fails closed on all invalid configurations', () => {
  const cases = [
    ['missing', undefined],
    ['empty string', '   '],
    ['bad json', '{not-json'],
    ['empty array', '[]'],
    ['not array', '{}'],
    ['duplicate id', JSON.stringify([makeRecord(), makeRecord({ sha256: sha('tok-2') })])],
    ['duplicate sha256', JSON.stringify([makeRecord(), makeRecord({ id: 'second' })])],
    ['short hex', JSON.stringify([makeRecord({ sha256: 'deadbeef' })])],
    ['uppercase hex', JSON.stringify([makeRecord({ sha256: sha('tok').toUpperCase() })])],
    ['unknown scope', JSON.stringify([makeRecord({ scopes: ['read', 'delete_all'] })])],
    ['duplicate scope', JSON.stringify([makeRecord({ scopes: ['read', 'read'] })])],
    ['invalid timezone', JSON.stringify([makeRecord({ timezone: 'Mars/Olympus_Mons' })])],
    ['missing uid', JSON.stringify([makeRecord({ uid: '' })])],
    ['non-boolean active', JSON.stringify([makeRecord({ active: 'true' })])],
  ];

  for (const [label, raw] of cases) {
    assert.throws(() => loadAndValidateTokens(raw), Error, `Expected fail-closed for: ${label}`);
  }
});

test('authenticateBearer matches active token, rejects inactive/malformed', () => {
  const recs = loadAndValidateTokens(
    JSON.stringify([
      makeRecord({ id: 'active-tom', sha256: sha('tok-active'), active: true }),
      makeRecord({ id: 'revoked-tom', sha256: sha('tok-revoked'), active: false }),
    ]),
  );

  const hit = authenticateBearer('Bearer tok-active', recs);
  assert.equal(hit?.id, 'active-tom');
  assert.equal(authenticateBearer('Bearer tok-revoked', recs), null);
  assert.equal(authenticateBearer('Basic tok-active', recs), null);
  assert.equal(authenticateBearer('Bearer wrong', recs), null);
  assert.equal(authenticateBearer(undefined, recs), null);
});

test('getMissingScopes returns only absent scopes', () => {
  const [rec] = loadAndValidateTokens(JSON.stringify([makeRecord({ scopes: ['read', 'log_food'] })]));
  assert.deepEqual(getMissingScopes(rec, ['read']), []);
  assert.deepEqual(getMissingScopes(rec, ['read', 'edit_food']), ['edit_food']);
});
