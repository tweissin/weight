import { authenticateBearer, getMissingScopes, loadAndValidateTokens } from './auth.js';
import {
  COLLECTIONS,
  DOC_ID_REGEX,
  EXERCISE_CATEGORIES,
  FOOD_CATEGORIES,
  IDEMPOTENCY_KEY_REGEX,
  LIMITS,
  MEAL_ORDER,
} from './constants.js';
import {
  diffDays,
  getTodayInTimezone,
  isDateWithinWriteBounds,
  isValidCalendarDate,
  shiftDate,
} from './dates.js';
import {
  canonicalStringify,
  computeDiff,
  normalizeAndValidateCustomFoodCreate,
  normalizeAndValidateCustomFoodPatch,
  normalizeAndValidateDailyStatusPatch,
  normalizeAndValidateExerciseCreate,
  normalizeAndValidateExercisePatch,
  normalizeAndValidateFoodCreate,
  normalizeAndValidateFoodPatch,
  normalizeAndValidateWeightPut,
  normalizeMealType,
  sha256Hex,
} from './normalize.js';
import {
  applyWriteRateLimitIncrements,
  createInMemoryLimiter,
  evaluateWriteRateLimits,
  getRateLimitBucketRefs,
} from './rateLimit.js';
import { buildDailySummary, calculateRecommendedBudgetFromProfile } from './summary.js';

const MEAL_RANK = new Map(MEAL_ORDER.map((m, idx) => [m, idx]));
const CATEGORY_SET = new Set(FOOD_CATEGORIES);
const EXERCISE_CATEGORY_SET = new Set(EXERCISE_CATEGORIES);

function toIsoString(val) {
  if (!val) return null;
  if (typeof val.toDate === 'function') {
    return val.toDate().toISOString();
  }
  if (val instanceof Date) {
    return val.toISOString();
  }
  if (typeof val === 'string') {
    return val;
  }
  if (typeof val === 'number' && Number.isFinite(val)) {
    return new Date(val).toISOString();
  }
  return null;
}

function toEpochMs(val) {
  if (!val) return 0;
  if (typeof val.toMillis === 'function') {
    return val.toMillis();
  }
  if (typeof val.toDate === 'function') {
    return val.toDate().getTime();
  }
  if (val instanceof Date) {
    return val.getTime();
  }
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof val === 'number' && Number.isFinite(val)) {
    return val;
  }
  return 0;
}

function normalizeVersion(val) {
  return typeof val === 'number' && Number.isInteger(val) && val >= 1 ? val : 1;
}

function serializeDoc(id, data) {
  const out = { id, ...data };
  out.version = normalizeVersion(data.version);
  if (data.createdAt !== undefined) out.createdAt = toIsoString(data.createdAt);
  if (data.updatedAt !== undefined) out.updatedAt = toIsoString(data.updatedAt);
  return out;
}

function getHeader(req, name) {
  const lower = name.toLowerCase();
  const headers = req.headers || {};
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) {
      return Array.isArray(v) ? v[0] : v;
    }
  }
  return undefined;
}

function sendJson(res, status, payload, extraHeaders = {}) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, String(v));
  }
  res.status(status).send(JSON.stringify(payload));
}

function parseIfMatch(rawHeader) {
  if (rawHeader === undefined) return { value: null };
  if (typeof rawHeader !== 'string') return { error: 'invalid_if_match' };
  const trimmed = rawHeader.trim();
  const m = /^(?:"(\d+)"|(\d+))$/.exec(trimmed);
  if (!m) return { error: 'invalid_if_match' };
  const num = Number(m[1] || m[2]);
  if (!Number.isSafeInteger(num) || num < 1) return { error: 'invalid_if_match' };
  return { value: num };
}

function parsePositiveIntParam(raw, minVal, maxVal) {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < minVal || n > maxVal) return null;
  return n;
}

function parseBoolParam(raw) {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return null;
}

function parseJsonBody(req) {
  const ct = getHeader(req, 'content-type') || '';
  const mediaType = ct.split(';')[0].trim().toLowerCase();
  if (mediaType !== 'application/json') {
    return { status: 415, error: { error: 'unsupported_media_type' } };
  }

  if (Buffer.isBuffer(req.rawBody)) {
    if (req.rawBody.length > LIMITS.MAX_BODY_BYTES) {
      return { status: 413, error: { error: 'payload_too_large' } };
    }
    const text = req.rawBody.toString('utf8');
    if (text.trim().length === 0) {
      return { status: 400, error: { error: 'invalid_json' } };
    }
    try {
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { status: 400, error: { error: 'invalid_json' } };
      }
      return { body: parsed };
    } catch {
      return { status: 400, error: { error: 'invalid_json' } };
    }
  }

  if (typeof req.rawBody === 'string') {
    if (Buffer.byteLength(req.rawBody, 'utf8') > LIMITS.MAX_BODY_BYTES) {
      return { status: 413, error: { error: 'payload_too_large' } };
    }
    try {
      const parsed = JSON.parse(req.rawBody);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { status: 400, error: { error: 'invalid_json' } };
      }
      return { body: parsed };
    } catch {
      return { status: 400, error: { error: 'invalid_json' } };
    }
  }

  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
    const serialized = JSON.stringify(req.body);
    if (Buffer.byteLength(serialized, 'utf8') > LIMITS.MAX_BODY_BYTES) {
      return { status: 413, error: { error: 'payload_too_large' } };
    }
    return { body: req.body };
  }

  return { status: 400, error: { error: 'invalid_json' } };
}

function getQueryObject(req) {
  const rawUrl = req.originalUrl || req.url || '/';
  const parsed = new URL(rawUrl, 'http://localhost');
  const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
  const params = new Map();
  let duplicate = null;
  for (const [k, v] of parsed.searchParams.entries()) {
    if (params.has(k)) {
      duplicate = k;
      break;
    }
    params.set(k, v);
  }
  return { pathname, params, duplicate };
}

export function createHandler({
  db,
  Timestamp,
  getTokenEnv = () => process.env.MUSE_WEIGHT_API_TOKENS,
  nowFn = () => new Date(),
  limiter = createInMemoryLimiter(),
  logger = console,
}) {
  let cachedTokens = null;
  let tokenLoadError = null;

  function ensureTokensLoaded() {
    if (cachedTokens) return { records: cachedTokens };
    if (tokenLoadError) return { error: tokenLoadError };
    try {
      cachedTokens = loadAndValidateTokens(getTokenEnv());
      return { records: cachedTokens };
    } catch (err) {
      tokenLoadError = err instanceof Error ? err.message : 'tokens_invalid';
      logger.error(JSON.stringify({ severity: 'ERROR', event: 'token_config_invalid', code: tokenLoadError }));
      return { error: tokenLoadError };
    }
  }

  function respondWriteError(res, status, payload, nowMs, extraHeaders = {}) {
    const errLimit = limiter.consumeWriteError(nowMs);
    if (!errLimit.allowed) {
      return sendJson(res, 429, { error: 'rate_limit_exceeded' }, { 'Retry-After': errLimit.retryAfterSec });
    }
    return sendJson(res, status, payload, extraHeaders);
  }

  function checkScopes(res, principal, requiredScopes, nowMs, isWrite) {
    const missing = getMissingScopes(principal, requiredScopes);
    if (missing.length > 0) {
      const payload = { error: 'forbidden', requiredScopes: missing };
      if (isWrite) {
        respondWriteError(res, 403, payload, nowMs);
      } else {
        sendJson(res, 403, payload);
      }
      return false;
    }
    return true;
  }

  function checkReadLimit(res, nowMs) {
    const readLim = limiter.consumeRead(nowMs);
    if (!readLim.allowed) {
      sendJson(res, 429, { error: 'rate_limit_exceeded' }, { 'Retry-After': readLim.retryAfterSec });
      return false;
    }
    return true;
  }

  async function handleGetSummary(res, principal, params, nowDate) {
    const nowMs = nowDate.getTime();
    if (!checkScopes(res, principal, ['read'], nowMs, false)) return;
    if (!checkReadLimit(res, nowMs)) return;

    for (const key of params.keys()) {
      if (key !== 'date') {
        return sendJson(res, 400, { error: 'unknown_query_param', param: key });
      }
    }

    let date = getTodayInTimezone(principal.timezone, nowDate);
    if (params.has('date')) {
      const rawDate = params.get('date');
      if (!isValidCalendarDate(rawDate)) {
        return sendJson(res, 400, { error: 'invalid_date' });
      }
      date = rawDate;
    }

    // No .limit() on single-day food/exercise reads so daily sums are never silently truncated.
    const profileRef = db.collection(COLLECTIONS.PROFILES).doc(principal.uid);
    const statusRef = db.collection(COLLECTIONS.DAILY_STATUS).doc(`${principal.uid}_${date}`);
    const foodsQuery = db
      .collection(COLLECTIONS.FOOD_ENTRIES)
      .where('ownerId', '==', principal.uid)
      .where('date', '==', date);
    const exercisesQuery = db
      .collection(COLLECTIONS.EXERCISE_ENTRIES)
      .where('ownerId', '==', principal.uid)
      .where('date', '==', date);

    const [profileSnap, statusSnap, foodsSnap, exercisesSnap] = await Promise.all([
      profileRef.get(),
      statusRef.get(),
      foodsQuery.get(),
      exercisesQuery.get(),
    ]);

    const foodEntries = foodsSnap.docs.map((d) => d.data());
    const exerciseEntries = exercisesSnap.docs.map((d) => d.data());
    const { summary, warnings } = buildDailySummary({
      date,
      profileData: profileSnap.exists ? profileSnap.data() : null,
      hasSavedProfile: profileSnap.exists,
      foodEntries,
      exerciseEntries,
      dailyStatusData: statusSnap.exists ? statusSnap.data() : null,
      nowDate,
    });

    if (warnings.length > 0) {
      logger.warn(JSON.stringify({ severity: 'WARNING', event: 'summary_profile_fallback', warnings }));
    }

    return sendJson(res, 200, summary);
  }

  async function handleGetFoods(res, principal, params, nowDate) {
    const nowMs = nowDate.getTime();
    if (!checkScopes(res, principal, ['read'], nowMs, false)) return;
    if (!checkReadLimit(res, nowMs)) return;

    const allowedParams = new Set(['date', 'days', 'from', 'to', 'mealType', 'limit']);
    for (const key of params.keys()) {
      if (!allowedParams.has(key)) {
        return sendJson(res, 400, { error: 'unknown_query_param', param: key });
      }
    }

    const hasDate = params.has('date');
    const hasDays = params.has('days');
    const hasFrom = params.has('from');
    const hasTo = params.has('to');

    if ((hasFrom && !hasTo) || (!hasFrom && hasTo)) {
      return sendJson(res, 400, { error: 'invalid_date_range' });
    }
    const modeCount = (hasDate ? 1 : 0) + (hasDays ? 1 : 0) + (hasFrom ? 1 : 0);
    if (modeCount > 1) {
      return sendJson(res, 400, { error: 'conflicting_date_params' });
    }

    const today = getTodayInTimezone(principal.timezone, nowDate);
    let from = today;
    let to = today;

    if (hasDate) {
      const d = params.get('date');
      if (!isValidCalendarDate(d)) return sendJson(res, 400, { error: 'invalid_date' });
      from = d;
      to = d;
    } else if (hasDays) {
      const days = parsePositiveIntParam(params.get('days'), 1, LIMITS.MAX_RANGE_DAYS);
      if (days === null) return sendJson(res, 400, { error: 'invalid_days' });
      from = shiftDate(today, -(days - 1));
      to = today;
    } else if (hasFrom && hasTo) {
      const f = params.get('from');
      const t = params.get('to');
      if (!isValidCalendarDate(f) || !isValidCalendarDate(t) || f > t) {
        return sendJson(res, 400, { error: 'invalid_date_range' });
      }
      if (diffDays(f, t) + 1 > LIMITS.MAX_RANGE_DAYS) {
        return sendJson(res, 400, { error: 'date_range_too_large' });
      }
      from = f;
      to = t;
    }

    let mealFilter = null;
    if (params.has('mealType')) {
      mealFilter = normalizeMealType(params.get('mealType'));
      if (!mealFilter) return sendJson(res, 400, { error: 'invalid_meal_type' });
    }

    let limit = LIMITS.DEFAULT_LIST_LIMIT;
    if (params.has('limit')) {
      const parsedLimit = parsePositiveIntParam(params.get('limit'), 1, LIMITS.MAX_LIST_LIMIT);
      if (parsedLimit === null) return sendJson(res, 400, { error: 'invalid_limit' });
      limit = parsedLimit;
    }

    // Fetch full range up to MAX_FOODS_SCAN BEFORE sorting so slicing is deterministic.
    const query = db
      .collection(COLLECTIONS.FOOD_ENTRIES)
      .where('ownerId', '==', principal.uid)
      .where('date', '>=', from)
      .where('date', '<=', to)
      .orderBy('date', 'asc')
      .limit(LIMITS.MAX_FOODS_SCAN);

    const snap = await query.get();
    const scanHitCap = snap.docs.length >= LIMITS.MAX_FOODS_SCAN;

    let rows = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
    if (mealFilter) {
      rows = rows.filter((r) => r.data.mealType === mealFilter);
    }

    rows.sort((a, b) => {
      if (a.data.date !== b.data.date) return b.data.date.localeCompare(a.data.date);
      const rankDiff = (MEAL_RANK.get(a.data.mealType) ?? 99) - (MEAL_RANK.get(b.data.mealType) ?? 99);
      if (rankDiff !== 0) return rankDiff;
      const createdDiff = toEpochMs(a.data.createdAt) - toEpochMs(b.data.createdAt);
      if (createdDiff !== 0) return createdDiff;
      return String(a.data.name || '').localeCompare(String(b.data.name || ''));
    });

    const truncated = scanHitCap || rows.length > limit;
    const sliced = rows.slice(0, limit).map((r) => serializeDoc(r.id, r.data));

    return sendJson(res, 200, {
      from,
      to,
      count: sliced.length,
      truncated,
      generatedAt: nowDate.toISOString(),
      items: sliced,
    });
  }

  async function handleGetCustomFoods(res, principal, params, nowDate) {
    const nowMs = nowDate.getTime();
    if (!checkScopes(res, principal, ['read'], nowMs, false)) return;
    if (!checkReadLimit(res, nowMs)) return;

    const allowedParams = new Set(['q', 'favoritesOnly', 'category', 'limit']);
    for (const key of params.keys()) {
      if (!allowedParams.has(key)) {
        return sendJson(res, 400, { error: 'unknown_query_param', param: key });
      }
    }

    let q = '';
    if (params.has('q')) {
      const rawQ = params.get('q').trim();
      if (rawQ.length > 80) return sendJson(res, 400, { error: 'invalid_query' });
      q = rawQ.toLowerCase();
    }

    let favoritesOnly = false;
    if (params.has('favoritesOnly')) {
      const b = parseBoolParam(params.get('favoritesOnly'));
      if (b === null) return sendJson(res, 400, { error: 'invalid_favorites_only' });
      favoritesOnly = b;
    }

    let category = null;
    if (params.has('category')) {
      const c = params.get('category').trim().toLowerCase();
      if (!CATEGORY_SET.has(c)) return sendJson(res, 400, { error: 'invalid_category' });
      category = c;
    }

    let limit = LIMITS.DEFAULT_LIST_LIMIT;
    if (params.has('limit')) {
      const parsedLimit = parsePositiveIntParam(params.get('limit'), 1, LIMITS.MAX_LIST_LIMIT);
      if (parsedLimit === null) return sendJson(res, 400, { error: 'invalid_limit' });
      limit = parsedLimit;
    }

    const snap = await db
      .collection(COLLECTIONS.CUSTOM_FOODS)
      .where('ownerId', '==', principal.uid)
      .limit(LIMITS.MAX_CUSTOM_FOODS_SCAN)
      .get();

    const scanHitCap = snap.docs.length >= LIMITS.MAX_CUSTOM_FOODS_SCAN;
    let rows = snap.docs.map((d) => ({ id: d.id, data: d.data() }));

    if (favoritesOnly) {
      rows = rows.filter((r) => r.data.isFavorite === true);
    }
    if (category) {
      rows = rows.filter((r) => r.data.category === category);
    }
    if (q) {
      rows = rows.filter((r) => {
        const name = String(r.data.name || '').toLowerCase();
        const brand = String(r.data.brand || '').toLowerCase();
        return name.includes(q) || brand.includes(q);
      });
    }

    rows.sort((a, b) => {
      const favDiff = (b.data.isFavorite ? 1 : 0) - (a.data.isFavorite ? 1 : 0);
      if (favDiff !== 0) return favDiff;
      return String(a.data.name || '').localeCompare(String(b.data.name || ''));
    });

    const truncated = scanHitCap || rows.length > limit;
    const sliced = rows.slice(0, limit).map((r) => serializeDoc(r.id, r.data));

    return sendJson(res, 200, {
      count: sliced.length,
      truncated,
      generatedAt: nowDate.toISOString(),
      items: sliced,
    });
  }

  async function handlePostCreate({
    req,
    res,
    principal,
    nowDate,
    collectionName,
    routeKey,
    actionName,
    requiredScope,
    validator,
  }) {
    const nowMs = nowDate.getTime();
    if (!checkScopes(res, principal, [requiredScope], nowMs, true)) return;

    const idempKey = getHeader(req, 'idempotency-key');
    if (typeof idempKey !== 'string' || !IDEMPOTENCY_KEY_REGEX.test(idempKey)) {
      return respondWriteError(res, 400, { error: 'invalid_idempotency_key' }, nowMs);
    }

    const parsedBody = parseJsonBody(req);
    if (parsedBody.error) {
      return respondWriteError(res, parsedBody.status, parsedBody.error, nowMs);
    }

    const validation = validator(parsedBody.body, principal.timezone, nowDate);
    if (validation.error) {
      return respondWriteError(res, 400, validation.error, nowMs);
    }

    const normalizedData = validation.data;
    const requestHash = sha256Hex(canonicalStringify(normalizedData));
    const idemKeyHash = sha256Hex(`${principal.id}:${routeKey}:${idempKey}`);
    const idemRef = db.collection(COLLECTIONS.IDEMPOTENCY).doc(idemKeyHash);
    const bucketInfo = getRateLimitBucketRefs(db, principal.id, nowMs);
    const nowTs = Timestamp.fromMillis(nowMs);

    // Allocate one deterministic docRef outside transaction retry loop only for fresh creates.
    const docRef = db.collection(collectionName).doc();

    const outcome = await db.runTransaction(async (tx) => {
      // ALL reads before any writes.
      const idemSnap = await tx.get(idemRef);

      if (idemSnap.exists) {
        const idemData = idemSnap.data();
        const expiresMs = toEpochMs(idemData.expiresAt);
        // Explicitly check expiresAt in code because Firestore TTL deletion lags.
        if (expiresMs > nowMs) {
          if (idemData.requestHash !== requestHash) {
            return { status: 409, payload: { error: 'idempotency_key_conflict' }, isWriteError: true };
          }
          const existingRef = db.collection(idemData.collection || collectionName).doc(idemData.docId);
          const liveSnap = await tx.get(existingRef);
          if (liveSnap.exists) {
            return {
              status: 200,
              headers: { 'Idempotency-Replayed': 'true' },
              payload: { item: serializeDoc(liveSnap.id, liveSnap.data()), replayedDeleted: false },
            };
          }
          return {
            status: 200,
            headers: { 'Idempotency-Replayed': 'true' },
            payload: { item: idemData.responseItem, replayedDeleted: true },
          };
        }
      }

      const [minuteSnap, daySnap] = await Promise.all([
        tx.get(bucketInfo.minuteRef),
        tx.get(bucketInfo.dayRef),
      ]);
      const rl = evaluateWriteRateLimits(minuteSnap, daySnap, bucketInfo, nowMs);
      if (!rl.allowed) {
        return {
          status: 429,
          headers: { 'Retry-After': rl.retryAfterSec },
          payload: { error: 'rate_limit_exceeded' },
        };
      }

      const storedDoc = {
        ownerId: principal.uid,
        ...normalizedData,
        source: 'muse',
        version: 1,
        createdAt: nowTs,
        updatedAt: nowTs,
      };
      const serialized = serializeDoc(docRef.id, storedDoc);
      const auditRef = db.collection(COLLECTIONS.AUDIT_LOG).doc();

      tx.set(docRef, storedDoc);
      tx.set(idemRef, {
        principalId: principal.id,
        route: routeKey,
        requestHash,
        collection: collectionName,
        docId: docRef.id,
        responseItem: serialized,
        createdAt: nowTs,
        expiresAt: Timestamp.fromMillis(nowMs + LIMITS.IDEMPOTENCY_TTL_MS),
      });
      tx.set(auditRef, {
        timestamp: nowTs,
        expiresAt: Timestamp.fromMillis(nowMs + LIMITS.AUDIT_TTL_MS),
        action: actionName,
        principalId: principal.id,
        principal: principal.principal,
        uid: principal.uid,
        initials: principal.initials,
        collection: collectionName,
        docId: docRef.id,
        idempotencyKeyHash: idemKeyHash,
        before: null,
        after: serialized,
        changedFields: Object.keys(normalizedData),
      });
      applyWriteRateLimitIncrements(tx, rl, bucketInfo, Timestamp, nowMs);

      return { status: 201, payload: { item: serialized } };
    });

    if (outcome.isWriteError) {
      return respondWriteError(res, outcome.status, outcome.payload, nowMs, outcome.headers);
    }
    return sendJson(res, outcome.status, outcome.payload, outcome.headers);
  }

  async function handlePatchDoc({
    req,
    res,
    principal,
    nowDate,
    docId,
    collectionName,
    actionName,
    requiredScope,
    validator,
  }) {
    const nowMs = nowDate.getTime();
    if (!checkScopes(res, principal, [requiredScope], nowMs, true)) return;

    if (!DOC_ID_REGEX.test(docId)) {
      return respondWriteError(res, 400, { error: 'invalid_id' }, nowMs);
    }

    const ifMatchParsed = parseIfMatch(getHeader(req, 'if-match'));
    if (ifMatchParsed.error) {
      return respondWriteError(res, 400, { error: ifMatchParsed.error }, nowMs);
    }

    const parsedBody = parseJsonBody(req);
    if (parsedBody.error) {
      return respondWriteError(res, parsedBody.status, parsedBody.error, nowMs);
    }

    const docRef = db.collection(collectionName).doc(docId);
    const bucketInfo = getRateLimitBucketRefs(db, principal.id, nowMs);
    const nowTs = Timestamp.fromMillis(nowMs);

    const outcome = await db.runTransaction(async (tx) => {
      // ALL reads before any writes.
      const docSnap = await tx.get(docRef);
      if (!docSnap.exists || docSnap.data().ownerId !== principal.uid) {
        return { status: 404, payload: { error: 'not_found' }, isWriteError: true };
      }

      const existing = docSnap.data();
      const currentVersion = normalizeVersion(existing.version);
      if (ifMatchParsed.value !== null && ifMatchParsed.value !== currentVersion) {
        return {
          status: 409,
          payload: { error: 'version_conflict', currentVersion },
          isWriteError: true,
        };
      }

      const validation = validator(parsedBody.body, existing, principal.timezone, nowDate);
      if (validation.error) {
        return { status: 400, payload: validation.error, isWriteError: true };
      }

      const { before, after, changedFields } = computeDiff(existing, validation.updates);
      if (changedFields.length === 0) {
        // True no-op PATCH: no version bump, no audit log, no durable write quota consumed.
        return { status: 200, payload: { item: serializeDoc(docSnap.id, existing) } };
      }

      const [minuteSnap, daySnap] = await Promise.all([
        tx.get(bucketInfo.minuteRef),
        tx.get(bucketInfo.dayRef),
      ]);
      const rl = evaluateWriteRateLimits(minuteSnap, daySnap, bucketInfo, nowMs);
      if (!rl.allowed) {
        return {
          status: 429,
          headers: { 'Retry-After': rl.retryAfterSec },
          payload: { error: 'rate_limit_exceeded' },
        };
      }

      const nextVersion = currentVersion + 1;
      const updatePayload = {
        ...after,
        version: nextVersion,
        updatedAt: nowTs,
      };
      const updatedDoc = { ...existing, ...updatePayload };
      const serialized = serializeDoc(docSnap.id, updatedDoc);
      const auditRef = db.collection(COLLECTIONS.AUDIT_LOG).doc();

      tx.update(docRef, updatePayload);
      tx.set(auditRef, {
        timestamp: nowTs,
        expiresAt: Timestamp.fromMillis(nowMs + LIMITS.AUDIT_TTL_MS),
        action: actionName,
        principalId: principal.id,
        principal: principal.principal,
        uid: principal.uid,
        initials: principal.initials,
        collection: collectionName,
        docId: docSnap.id,
        before,
        after,
        changedFields,
      });
      applyWriteRateLimitIncrements(tx, rl, bucketInfo, Timestamp, nowMs);

      return { status: 200, payload: { item: serialized } };
    });

    if (outcome.isWriteError) {
      return respondWriteError(res, outcome.status, outcome.payload, nowMs, outcome.headers);
    }
    return sendJson(res, outcome.status, outcome.payload, outcome.headers);
  }

  async function handleGetWeight(res, principal, params, nowDate) {
    const nowMs = nowDate.getTime();
    if (!checkScopes(res, principal, ['read'], nowMs, false)) return;
    if (!checkReadLimit(res, nowMs)) return;

    const allowedParams = new Set(['date', 'days', 'from', 'to', 'limit']);
    for (const key of params.keys()) {
      if (!allowedParams.has(key)) {
        return sendJson(res, 400, { error: 'unknown_query_param', param: key });
      }
    }

    const hasDate = params.has('date');
    const hasDays = params.has('days');
    const hasFrom = params.has('from');
    const hasTo = params.has('to');

    if ((hasFrom && !hasTo) || (!hasFrom && hasTo)) {
      return sendJson(res, 400, { error: 'invalid_date_range' });
    }
    const modeCount = (hasDate ? 1 : 0) + (hasDays ? 1 : 0) + (hasFrom ? 1 : 0);
    if (modeCount > 1) {
      return sendJson(res, 400, { error: 'conflicting_date_params' });
    }

    const today = getTodayInTimezone(principal.timezone, nowDate);
    let from = shiftDate(today, -29); // default 30 days inclusive ending today
    let to = today;

    if (hasDate) {
      const d = params.get('date');
      if (!isValidCalendarDate(d)) return sendJson(res, 400, { error: 'invalid_date' });
      from = d;
      to = d;
    } else if (hasDays) {
      const days = parsePositiveIntParam(params.get('days'), 1, LIMITS.MAX_WEIGHT_RANGE_DAYS);
      if (days === null) return sendJson(res, 400, { error: 'invalid_days' });
      from = shiftDate(today, -(days - 1));
      to = today;
    } else if (hasFrom && hasTo) {
      const f = params.get('from');
      const t = params.get('to');
      if (!isValidCalendarDate(f) || !isValidCalendarDate(t) || f > t) {
        return sendJson(res, 400, { error: 'invalid_date_range' });
      }
      if (diffDays(f, t) + 1 > LIMITS.MAX_WEIGHT_RANGE_DAYS) {
        return sendJson(res, 400, { error: 'date_range_too_large' });
      }
      from = f;
      to = t;
    }

    let limit = LIMITS.DEFAULT_LIST_LIMIT;
    if (params.has('limit')) {
      const parsedLimit = parsePositiveIntParam(params.get('limit'), 1, LIMITS.MAX_LIST_LIMIT);
      if (parsedLimit === null) return sendJson(res, 400, { error: 'invalid_limit' });
      limit = parsedLimit;
    }

    const snap = await db
      .collection(COLLECTIONS.WEIGHT_ENTRIES)
      .where('ownerId', '==', principal.uid)
      .where('date', '>=', from)
      .where('date', '<=', to)
      .orderBy('date', 'asc')
      .limit(LIMITS.MAX_WEIGHT_SCAN)
      .get();

    const scanHitCap = snap.docs.length >= LIMITS.MAX_WEIGHT_SCAN;
    const rows = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
    rows.sort((a, b) => String(b.data.date || '').localeCompare(String(a.data.date || '')));

    const truncated = scanHitCap || rows.length > limit;
    const sliced = rows.slice(0, limit).map((r) => serializeDoc(r.id, r.data));

    return sendJson(res, 200, {
      from,
      to,
      count: sliced.length,
      truncated,
      generatedAt: nowDate.toISOString(),
      items: sliced,
    });
  }

  async function handlePutWeight(req, res, principal, date, nowDate) {
    const nowMs = nowDate.getTime();
    if (!checkScopes(res, principal, ['log_weight'], nowMs, true)) return;

    if (!isValidCalendarDate(date)) {
      return respondWriteError(res, 400, { error: 'invalid_date' }, nowMs);
    }
    if (!isDateWithinWriteBounds(date, principal.timezone, nowDate, LIMITS.WEIGHT_WRITE_PAST_DAYS_MAX)) {
      return respondWriteError(
        res,
        400,
        { error: 'date_out_of_range', message: 'date must be within 3650 days in the past and 1 day in the future' },
        nowMs,
      );
    }

    const ifMatchParsed = parseIfMatch(getHeader(req, 'if-match'));
    if (ifMatchParsed.error) {
      return respondWriteError(res, 400, { error: ifMatchParsed.error }, nowMs);
    }

    const parsedBody = parseJsonBody(req);
    if (parsedBody.error) {
      return respondWriteError(res, parsedBody.status, parsedBody.error, nowMs);
    }

    const validation = normalizeAndValidateWeightPut(parsedBody.body);
    if (validation.error) {
      return respondWriteError(res, 400, validation.error, nowMs);
    }

    const entryId = `${principal.uid}_${date}`;
    const weightRef = db.collection(COLLECTIONS.WEIGHT_ENTRIES).doc(entryId);
    const profileRef = db.collection(COLLECTIONS.PROFILES).doc(principal.uid);
    const newerQuery = db
      .collection(COLLECTIONS.WEIGHT_ENTRIES)
      .where('ownerId', '==', principal.uid)
      .where('date', '>', date)
      .orderBy('date', 'asc')
      .limit(1);
    const bucketInfo = getRateLimitBucketRefs(db, principal.id, nowMs);
    const nowTs = Timestamp.fromMillis(nowMs);

    function computeProfileSyncUpdates(profileSnap, newerSnap, weightLbs) {
      if (!profileSnap.exists || !newerSnap.empty) return null;
      const pData = profileSnap.data() || {};
      const updates = {};
      if (pData.currentWeightLbs !== weightLbs) {
        updates.currentWeightLbs = weightLbs;
      }
      if (pData.customBudgetOverride !== true) {
        const recBudget = calculateRecommendedBudgetFromProfile(pData, weightLbs);
        if (recBudget !== null && pData.dailyCalorieBudget !== recBudget) {
          updates.dailyCalorieBudget = recBudget;
        }
      }
      return Object.keys(updates).length > 0 ? updates : null;
    }

    const outcome = await db.runTransaction(async (tx) => {
      // ALL reads before any writes.
      const [weightSnap, profileSnap, newerSnap] = await Promise.all([
        tx.get(weightRef),
        tx.get(profileRef),
        tx.get(newerQuery),
      ]);

      if (!weightSnap.exists) {
        if (ifMatchParsed.value !== null) {
          return {
            status: 409,
            payload: { error: 'version_conflict', currentVersion: 0 },
            isWriteError: true,
          };
        }

        const [minuteSnap, daySnap] = await Promise.all([
          tx.get(bucketInfo.minuteRef),
          tx.get(bucketInfo.dayRef),
        ]);
        const rl = evaluateWriteRateLimits(minuteSnap, daySnap, bucketInfo, nowMs);
        if (!rl.allowed) {
          return {
            status: 429,
            headers: { 'Retry-After': rl.retryAfterSec },
            payload: { error: 'rate_limit_exceeded' },
          };
        }

        const storedDoc = {
          ownerId: principal.uid,
          date,
          weightLbs: validation.data.weightLbs,
          note: validation.data.note !== undefined ? validation.data.note : '',
          source: 'muse',
          version: 1,
          createdAt: nowTs,
          updatedAt: nowTs,
        };
        const serialized = serializeDoc(entryId, storedDoc);
        const auditRef = db.collection(COLLECTIONS.AUDIT_LOG).doc();
        const profileUpdates = computeProfileSyncUpdates(profileSnap, newerSnap, storedDoc.weightLbs);

        tx.set(weightRef, storedDoc);
        if (profileUpdates) {
          tx.update(profileRef, { ...profileUpdates, updatedAt: nowTs });
        }
        tx.set(auditRef, {
          timestamp: nowTs,
          expiresAt: Timestamp.fromMillis(nowMs + LIMITS.AUDIT_TTL_MS),
          action: 'weight.create',
          principalId: principal.id,
          principal: principal.principal,
          uid: principal.uid,
          initials: principal.initials,
          collection: COLLECTIONS.WEIGHT_ENTRIES,
          docId: entryId,
          before: null,
          after: serialized,
          changedFields: ['date', 'weightLbs', 'note'],
        });
        applyWriteRateLimitIncrements(tx, rl, bucketInfo, Timestamp, nowMs);

        return { status: 201, payload: { item: serialized, profileUpdated: Boolean(profileUpdates) } };
      }

      const existing = weightSnap.data();
      if (existing.ownerId !== principal.uid) {
        return { status: 404, payload: { error: 'not_found' }, isWriteError: true };
      }

      const currentVersion = normalizeVersion(existing.version);
      if (ifMatchParsed.value !== null && ifMatchParsed.value !== currentVersion) {
        return {
          status: 409,
          payload: { error: 'version_conflict', currentVersion },
          isWriteError: true,
        };
      }

      const candidate = { weightLbs: validation.data.weightLbs };
      if (validation.data.note !== undefined) {
        candidate.note = validation.data.note;
      }
      const { before, after, changedFields } = computeDiff(existing, candidate);
      if (changedFields.length === 0) {
        return {
          status: 200,
          payload: { item: serializeDoc(entryId, existing), profileUpdated: false },
        };
      }

      const [minuteSnap, daySnap] = await Promise.all([
        tx.get(bucketInfo.minuteRef),
        tx.get(bucketInfo.dayRef),
      ]);
      const rl = evaluateWriteRateLimits(minuteSnap, daySnap, bucketInfo, nowMs);
      if (!rl.allowed) {
        return {
          status: 429,
          headers: { 'Retry-After': rl.retryAfterSec },
          payload: { error: 'rate_limit_exceeded' },
        };
      }

      const nextVersion = currentVersion + 1;
      const updatePayload = {
        ...after,
        version: nextVersion,
        updatedAt: nowTs,
      };
      const serialized = serializeDoc(entryId, { ...existing, ...updatePayload });
      const auditRef = db.collection(COLLECTIONS.AUDIT_LOG).doc();
      const profileUpdates = computeProfileSyncUpdates(profileSnap, newerSnap, validation.data.weightLbs);

      tx.update(weightRef, updatePayload);
      if (profileUpdates) {
        tx.update(profileRef, { ...profileUpdates, updatedAt: nowTs });
      }
      tx.set(auditRef, {
        timestamp: nowTs,
        expiresAt: Timestamp.fromMillis(nowMs + LIMITS.AUDIT_TTL_MS),
        action: 'weight.update',
        principalId: principal.id,
        principal: principal.principal,
        uid: principal.uid,
        initials: principal.initials,
        collection: COLLECTIONS.WEIGHT_ENTRIES,
        docId: entryId,
        before,
        after,
        changedFields,
      });
      applyWriteRateLimitIncrements(tx, rl, bucketInfo, Timestamp, nowMs);

      return { status: 200, payload: { item: serialized, profileUpdated: Boolean(profileUpdates) } };
    });

    if (outcome.isWriteError) {
      return respondWriteError(res, outcome.status, outcome.payload, nowMs, outcome.headers);
    }
    return sendJson(res, outcome.status, outcome.payload, outcome.headers);
  }

  async function handleGetExercise(res, principal, params, nowDate) {
    const nowMs = nowDate.getTime();
    if (!checkScopes(res, principal, ['read'], nowMs, false)) return;
    if (!checkReadLimit(res, nowMs)) return;

    const allowedParams = new Set(['date', 'days', 'from', 'to', 'category', 'limit']);
    for (const key of params.keys()) {
      if (!allowedParams.has(key)) {
        return sendJson(res, 400, { error: 'unknown_query_param', param: key });
      }
    }

    const hasDate = params.has('date');
    const hasDays = params.has('days');
    const hasFrom = params.has('from');
    const hasTo = params.has('to');

    if ((hasFrom && !hasTo) || (!hasFrom && hasTo)) {
      return sendJson(res, 400, { error: 'invalid_date_range' });
    }
    const modeCount = (hasDate ? 1 : 0) + (hasDays ? 1 : 0) + (hasFrom ? 1 : 0);
    if (modeCount > 1) {
      return sendJson(res, 400, { error: 'conflicting_date_params' });
    }

    const today = getTodayInTimezone(principal.timezone, nowDate);
    let from = today;
    let to = today;

    if (hasDate) {
      const d = params.get('date');
      if (!isValidCalendarDate(d)) return sendJson(res, 400, { error: 'invalid_date' });
      from = d;
      to = d;
    } else if (hasDays) {
      const days = parsePositiveIntParam(params.get('days'), 1, LIMITS.MAX_RANGE_DAYS);
      if (days === null) return sendJson(res, 400, { error: 'invalid_days' });
      from = shiftDate(today, -(days - 1));
      to = today;
    } else if (hasFrom && hasTo) {
      const f = params.get('from');
      const t = params.get('to');
      if (!isValidCalendarDate(f) || !isValidCalendarDate(t) || f > t) {
        return sendJson(res, 400, { error: 'invalid_date_range' });
      }
      if (diffDays(f, t) + 1 > LIMITS.MAX_RANGE_DAYS) {
        return sendJson(res, 400, { error: 'date_range_too_large' });
      }
      from = f;
      to = t;
    }

    let categoryFilter = null;
    if (params.has('category')) {
      const c = params.get('category').trim().toLowerCase();
      if (!EXERCISE_CATEGORY_SET.has(c)) {
        return sendJson(res, 400, { error: 'invalid_category' });
      }
      categoryFilter = c;
    }

    let limit = LIMITS.DEFAULT_LIST_LIMIT;
    if (params.has('limit')) {
      const parsedLimit = parsePositiveIntParam(params.get('limit'), 1, LIMITS.MAX_LIST_LIMIT);
      if (parsedLimit === null) return sendJson(res, 400, { error: 'invalid_limit' });
      limit = parsedLimit;
    }

    const snap = await db
      .collection(COLLECTIONS.EXERCISE_ENTRIES)
      .where('ownerId', '==', principal.uid)
      .where('date', '>=', from)
      .where('date', '<=', to)
      .orderBy('date', 'asc')
      .limit(LIMITS.MAX_EXERCISE_SCAN)
      .get();

    const scanHitCap = snap.docs.length >= LIMITS.MAX_EXERCISE_SCAN;
    let rows = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
    if (categoryFilter) {
      rows = rows.filter((r) => r.data.category === categoryFilter);
    }

    rows.sort((a, b) => {
      if (a.data.date !== b.data.date) return String(b.data.date || '').localeCompare(String(a.data.date || ''));
      const createdDiff = toEpochMs(a.data.createdAt) - toEpochMs(b.data.createdAt);
      if (createdDiff !== 0) return createdDiff;
      return String(a.data.name || '').localeCompare(String(b.data.name || ''));
    });

    const truncated = scanHitCap || rows.length > limit;
    const sliced = rows.slice(0, limit).map((r) => serializeDoc(r.id, r.data));

    return sendJson(res, 200, {
      from,
      to,
      count: sliced.length,
      truncated,
      generatedAt: nowDate.toISOString(),
      items: sliced,
    });
  }

  async function handlePatchDailyStatus(req, res, principal, date, nowDate) {
    const nowMs = nowDate.getTime();

    // Up-front probe guard: caller must hold at least one daily-status write scope.
    if (!principal.scopeSet.has('log_water') && !principal.scopeSet.has('mark_done')) {
      return respondWriteError(
        res,
        403,
        { error: 'forbidden', requiredScopes: ['log_water', 'mark_done'] },
        nowMs,
      );
    }

    if (!isValidCalendarDate(date)) {
      return respondWriteError(res, 400, { error: 'invalid_date' }, nowMs);
    }
    if (!isDateWithinWriteBounds(date, principal.timezone, nowDate)) {
      return respondWriteError(
        res,
        400,
        { error: 'date_out_of_range', message: 'date must be within 730 days in the past and 1 day in the future' },
        nowMs,
      );
    }

    const ifMatchParsed = parseIfMatch(getHeader(req, 'if-match'));
    if (ifMatchParsed.error) {
      return respondWriteError(res, 400, { error: ifMatchParsed.error }, nowMs);
    }

    const parsedBody = parseJsonBody(req);
    if (parsedBody.error) {
      return respondWriteError(res, parsedBody.status, parsedBody.error, nowMs);
    }

    const validation = normalizeAndValidateDailyStatusPatch(parsedBody.body);
    if (validation.error) {
      return respondWriteError(res, 400, validation.error, nowMs);
    }

    if (!checkScopes(res, principal, validation.requiredScopes, nowMs, true)) return;

    const statusId = `${principal.uid}_${date}`;
    const statusRef = db.collection(COLLECTIONS.DAILY_STATUS).doc(statusId);
    const profileRef = db.collection(COLLECTIONS.PROFILES).doc(principal.uid);
    const bucketInfo = getRateLimitBucketRefs(db, principal.id, nowMs);
    const nowTs = Timestamp.fromMillis(nowMs);
    const input = validation.data;

    const outcome = await db.runTransaction(async (tx) => {
      // ALL reads before any writes.
      const [statusSnap, profileSnap] = await Promise.all([
        tx.get(statusRef),
        tx.get(profileRef),
      ]);

      if (!statusSnap.exists) {
        if (ifMatchParsed.value !== null) {
          return {
            status: 409,
            payload: { error: 'version_conflict', currentVersion: 0 },
            isWriteError: true,
          };
        }

        const [minuteSnap, daySnap] = await Promise.all([
          tx.get(bucketInfo.minuteRef),
          tx.get(bucketInfo.dayRef),
        ]);
        const rl = evaluateWriteRateLimits(minuteSnap, daySnap, bucketInfo, nowMs);
        if (!rl.allowed) {
          return {
            status: 429,
            headers: { 'Retry-After': rl.retryAfterSec },
            payload: { error: 'rate_limit_exceeded' },
          };
        }

        const pData = profileSnap.exists ? profileSnap.data() || {} : {};
        const profileGoal =
          typeof pData.dailyWaterGoalOz === 'number' &&
          Number.isFinite(pData.dailyWaterGoalOz) &&
          pData.dailyWaterGoalOz >= 8 &&
          pData.dailyWaterGoalOz <= 300
            ? Math.round(pData.dailyWaterGoalOz)
            : 64;

        let initialWater = 0;
        if (input.waterOz !== undefined) {
          initialWater = input.waterOz;
        } else if (input.waterDeltaOz !== undefined) {
          initialWater = Math.max(0, Math.min(500, input.waterDeltaOz));
        }

        const storedDoc = {
          ownerId: principal.uid,
          date,
          isDoneLogging: input.isDoneLogging !== undefined ? input.isDoneLogging : false,
          waterOz: initialWater,
          waterGoalOz: input.waterGoalOz !== undefined ? input.waterGoalOz : profileGoal,
          source: 'muse',
          version: 1,
          createdAt: nowTs,
          updatedAt: nowTs,
        };
        const serialized = serializeDoc(statusId, storedDoc);
        const auditRef = db.collection(COLLECTIONS.AUDIT_LOG).doc();

        tx.set(statusRef, storedDoc);
        tx.set(auditRef, {
          timestamp: nowTs,
          expiresAt: Timestamp.fromMillis(nowMs + LIMITS.AUDIT_TTL_MS),
          action: 'daily_status.create',
          principalId: principal.id,
          principal: principal.principal,
          uid: principal.uid,
          initials: principal.initials,
          collection: COLLECTIONS.DAILY_STATUS,
          docId: statusId,
          before: null,
          after: serialized,
          changedFields: ['date', 'isDoneLogging', 'waterOz', 'waterGoalOz'],
        });
        applyWriteRateLimitIncrements(tx, rl, bucketInfo, Timestamp, nowMs);

        return { status: 201, payload: { item: serialized } };
      }

      const existing = statusSnap.data();
      if (existing.ownerId !== principal.uid) {
        return { status: 404, payload: { error: 'not_found' }, isWriteError: true };
      }

      const currentVersion = normalizeVersion(existing.version);
      if (ifMatchParsed.value !== null && ifMatchParsed.value !== currentVersion) {
        return {
          status: 409,
          payload: { error: 'version_conflict', currentVersion },
          isWriteError: true,
        };
      }

      const candidate = {};
      if (input.isDoneLogging !== undefined) {
        candidate.isDoneLogging = input.isDoneLogging;
      }
      if (input.waterOz !== undefined) {
        candidate.waterOz = input.waterOz;
      } else if (input.waterDeltaOz !== undefined) {
        const curWater = Number.isFinite(Number(existing.waterOz)) ? Number(existing.waterOz) : 0;
        candidate.waterOz = Math.max(0, Math.min(500, Math.round(curWater + input.waterDeltaOz)));
      }
      if (input.waterGoalOz !== undefined) {
        candidate.waterGoalOz = input.waterGoalOz;
      }

      const { before, after, changedFields } = computeDiff(existing, candidate);
      if (changedFields.length === 0) {
        return { status: 200, payload: { item: serializeDoc(statusId, existing) } };
      }

      const [minuteSnap, daySnap] = await Promise.all([
        tx.get(bucketInfo.minuteRef),
        tx.get(bucketInfo.dayRef),
      ]);
      const rl = evaluateWriteRateLimits(minuteSnap, daySnap, bucketInfo, nowMs);
      if (!rl.allowed) {
        return {
          status: 429,
          headers: { 'Retry-After': rl.retryAfterSec },
          payload: { error: 'rate_limit_exceeded' },
        };
      }

      const nextVersion = currentVersion + 1;
      const updatePayload = {
        ...after,
        version: nextVersion,
        updatedAt: nowTs,
      };
      const serialized = serializeDoc(statusId, { ...existing, ...updatePayload });
      const auditRef = db.collection(COLLECTIONS.AUDIT_LOG).doc();

      tx.update(statusRef, updatePayload);
      tx.set(auditRef, {
        timestamp: nowTs,
        expiresAt: Timestamp.fromMillis(nowMs + LIMITS.AUDIT_TTL_MS),
        action: 'daily_status.update',
        principalId: principal.id,
        principal: principal.principal,
        uid: principal.uid,
        initials: principal.initials,
        collection: COLLECTIONS.DAILY_STATUS,
        docId: statusId,
        before,
        after,
        changedFields,
      });
      applyWriteRateLimitIncrements(tx, rl, bucketInfo, Timestamp, nowMs);

      return { status: 200, payload: { item: serialized } };
    });

    if (outcome.isWriteError) {
      return respondWriteError(res, outcome.status, outcome.payload, nowMs, outcome.headers);
    }
    return sendJson(res, outcome.status, outcome.payload, outcome.headers);
  }

  return async function handleRequest(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    const nowDate = nowFn();
    const nowMs = nowDate.getTime();

    try {
      const preAuth = limiter.consumePreAuth(nowMs);
      if (!preAuth.allowed) {
        return sendJson(res, 429, { error: 'rate_limit_exceeded' }, { 'Retry-After': preAuth.retryAfterSec });
      }

      const tokenCfg = ensureTokensLoaded();
      if (tokenCfg.error) {
        return sendJson(res, 500, { error: 'server_misconfigured' });
      }

      const principal = authenticateBearer(getHeader(req, 'authorization'), tokenCfg.records);
      if (!principal) {
        return sendJson(res, 401, { error: 'unauthorized' });
      }

      const { pathname, params, duplicate } = getQueryObject(req);
      const method = String(req.method || 'GET').toUpperCase();

      if (duplicate !== null && method === 'GET') {
        return sendJson(res, 400, { error: 'duplicate_query_param', param: duplicate });
      }

      if (pathname === '/summary') {
        if (method !== 'GET') {
          return sendJson(res, 405, { error: 'method_not_allowed' }, { Allow: 'GET' });
        }
        return await handleGetSummary(res, principal, params, nowDate);
      }

      if (pathname === '/foods') {
        if (method === 'GET') {
          return await handleGetFoods(res, principal, params, nowDate);
        }
        if (method === 'POST') {
          return await handlePostCreate({
            req,
            res,
            principal,
            nowDate,
            collectionName: COLLECTIONS.FOOD_ENTRIES,
            routeKey: 'POST /foods',
            actionName: 'food.create',
            requiredScope: 'log_food',
            validator: normalizeAndValidateFoodCreate,
          });
        }
        return sendJson(res, 405, { error: 'method_not_allowed' }, { Allow: 'GET, POST' });
      }

      if (pathname.startsWith('/foods/')) {
        const docId = pathname.slice('/foods/'.length);
        if (docId.includes('/')) {
          return sendJson(res, 404, { error: 'not_found' });
        }
        if (method !== 'PATCH') {
          return sendJson(res, 405, { error: 'method_not_allowed' }, { Allow: 'PATCH' });
        }
        return await handlePatchDoc({
          req,
          res,
          principal,
          nowDate,
          docId,
          collectionName: COLLECTIONS.FOOD_ENTRIES,
          actionName: 'food.update',
          requiredScope: 'edit_food',
          validator: normalizeAndValidateFoodPatch,
        });
      }

      if (pathname === '/custom-foods') {
        if (method === 'GET') {
          return await handleGetCustomFoods(res, principal, params, nowDate);
        }
        if (method === 'POST') {
          return await handlePostCreate({
            req,
            res,
            principal,
            nowDate,
            collectionName: COLLECTIONS.CUSTOM_FOODS,
            routeKey: 'POST /custom-foods',
            actionName: 'custom_food.create',
            requiredScope: 'manage_custom_foods',
            validator: (body) => normalizeAndValidateCustomFoodCreate(body),
          });
        }
        return sendJson(res, 405, { error: 'method_not_allowed' }, { Allow: 'GET, POST' });
      }

      if (pathname.startsWith('/custom-foods/')) {
        const docId = pathname.slice('/custom-foods/'.length);
        if (docId.includes('/')) {
          return sendJson(res, 404, { error: 'not_found' });
        }
        if (method !== 'PATCH') {
          return sendJson(res, 405, { error: 'method_not_allowed' }, { Allow: 'PATCH' });
        }
        return await handlePatchDoc({
          req,
          res,
          principal,
          nowDate,
          docId,
          collectionName: COLLECTIONS.CUSTOM_FOODS,
          actionName: 'custom_food.update',
          requiredScope: 'manage_custom_foods',
          validator: (body, existing) => normalizeAndValidateCustomFoodPatch(body, existing),
        });
      }

      if (pathname === '/weight') {
        if (method !== 'GET') {
          return sendJson(res, 405, { error: 'method_not_allowed' }, { Allow: 'GET' });
        }
        return await handleGetWeight(res, principal, params, nowDate);
      }

      if (pathname.startsWith('/weight/')) {
        const dateParam = pathname.slice('/weight/'.length);
        if (dateParam.includes('/')) {
          return sendJson(res, 404, { error: 'not_found' });
        }
        if (method !== 'PUT') {
          return sendJson(res, 405, { error: 'method_not_allowed' }, { Allow: 'PUT' });
        }
        return await handlePutWeight(req, res, principal, dateParam, nowDate);
      }

      if (pathname === '/exercise') {
        if (method === 'GET') {
          return await handleGetExercise(res, principal, params, nowDate);
        }
        if (method === 'POST') {
          return await handlePostCreate({
            req,
            res,
            principal,
            nowDate,
            collectionName: COLLECTIONS.EXERCISE_ENTRIES,
            routeKey: 'POST /exercise',
            actionName: 'exercise.create',
            requiredScope: 'log_exercise',
            validator: normalizeAndValidateExerciseCreate,
          });
        }
        return sendJson(res, 405, { error: 'method_not_allowed' }, { Allow: 'GET, POST' });
      }

      if (pathname.startsWith('/exercise/')) {
        const docId = pathname.slice('/exercise/'.length);
        if (docId.includes('/')) {
          return sendJson(res, 404, { error: 'not_found' });
        }
        if (method !== 'PATCH') {
          return sendJson(res, 405, { error: 'method_not_allowed' }, { Allow: 'PATCH' });
        }
        return await handlePatchDoc({
          req,
          res,
          principal,
          nowDate,
          docId,
          collectionName: COLLECTIONS.EXERCISE_ENTRIES,
          actionName: 'exercise.update',
          requiredScope: 'log_exercise',
          validator: normalizeAndValidateExercisePatch,
        });
      }

      if (pathname.startsWith('/daily-status/')) {
        const dateParam = pathname.slice('/daily-status/'.length);
        if (dateParam.includes('/')) {
          return sendJson(res, 404, { error: 'not_found' });
        }
        if (method !== 'PATCH') {
          return sendJson(res, 405, { error: 'method_not_allowed' }, { Allow: 'PATCH' });
        }
        return await handlePatchDailyStatus(req, res, principal, dateParam, nowDate);
      }

      return sendJson(res, 404, { error: 'not_found' });
    } catch (err) {
      logger.error(
        JSON.stringify({
          severity: 'ERROR',
          event: 'unhandled_error',
          message: err instanceof Error ? err.message : 'unknown_error',
        }),
      );
      return sendJson(res, 500, { error: 'internal_error' });
    }
  };
}
