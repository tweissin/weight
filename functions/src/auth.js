import crypto from 'node:crypto';
import { PHASE_A_SCOPES, SHA256_HEX_REGEX } from './constants.js';

const VALID_SCOPES_SET = new Set(PHASE_A_SCOPES);

function isValidTimeZone(tz) {
  if (typeof tz !== 'string' || tz.trim().length === 0) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function isNonEmptyString(val, maxLen = 256) {
  return typeof val === 'string' && val.trim().length > 0 && val.length <= maxLen;
}

/**
 * Parses and validates MUSE_WEIGHT_API_TOKENS JSON fail-closed.
 * Throws Error with a structural error code only (never secret contents or hashes).
 */
export function loadAndValidateTokens(rawEnv) {
  if (typeof rawEnv !== 'string' || rawEnv.trim().length === 0) {
    throw new Error('tokens_missing');
  }

  let parsed;
  try {
    parsed = JSON.parse(rawEnv);
  } catch {
    throw new Error('tokens_invalid_json');
  }

  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('tokens_not_non_empty_array');
  }

  const seenIds = new Set();
  const seenHashes = new Set();
  const records = [];

  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error('token_record_invalid_type');
    }

    if (!isNonEmptyString(entry.id, 128)) throw new Error('token_id_invalid');
    if (seenIds.has(entry.id)) throw new Error('token_id_duplicate');
    seenIds.add(entry.id);

    if (!isNonEmptyString(entry.principal, 64)) throw new Error('token_principal_invalid');
    if (!isNonEmptyString(entry.label, 128)) throw new Error('token_label_invalid');
    if (!isNonEmptyString(entry.uid, 128)) throw new Error('token_uid_invalid');
    if (!isNonEmptyString(entry.initials, 16)) throw new Error('token_initials_invalid');
    if (!isValidTimeZone(entry.timezone)) throw new Error('token_timezone_invalid');

    if (typeof entry.sha256 !== 'string' || !SHA256_HEX_REGEX.test(entry.sha256)) {
      throw new Error('token_sha256_invalid');
    }
    if (seenHashes.has(entry.sha256)) throw new Error('token_sha256_duplicate');
    seenHashes.add(entry.sha256);

    if (!Array.isArray(entry.scopes) || entry.scopes.length === 0) {
      throw new Error('token_scopes_invalid');
    }
    const seenScopes = new Set();
    for (const scope of entry.scopes) {
      if (typeof scope !== 'string' || !VALID_SCOPES_SET.has(scope)) {
        throw new Error('token_scope_unknown');
      }
      if (seenScopes.has(scope)) throw new Error('token_scope_duplicate');
      seenScopes.add(scope);
    }

    if (typeof entry.active !== 'boolean') {
      throw new Error('token_active_invalid');
    }

    records.push({
      id: entry.id,
      principal: entry.principal,
      label: entry.label,
      uid: entry.uid,
      initials: entry.initials,
      timezone: entry.timezone,
      sha256Buf: Buffer.from(entry.sha256, 'hex'),
      scopes: Array.from(seenScopes),
      scopeSet: seenScopes,
      active: entry.active,
    });
  }

  return records;
}

/**
 * Constant-time bearer lookup iterating ALL active records (no early exit).
 */
export function authenticateBearer(authHeader, records) {
  if (typeof authHeader !== 'string') return null;
  const match = /^Bearer ([^\s]+)$/.exec(authHeader.trim());
  if (!match) return null;
  const rawToken = match[1];
  if (!rawToken) return null;

  const presentedDigest = crypto.createHash('sha256').update(rawToken, 'utf8').digest();
  let matched = null;

  for (const rec of records) {
    if (!rec.active) continue;
    const ok = crypto.timingSafeEqual(presentedDigest, rec.sha256Buf);
    if (ok) {
      matched = rec;
    }
  }

  return matched;
}

export function getMissingScopes(principal, requiredScopes) {
  return requiredScopes.filter((scope) => !principal.scopeSet.has(scope));
}
