import { COLLECTIONS, LIMITS } from './constants.js';

const WINDOW_MS = 60_000;

class SlidingWindow {
  constructor(limit) {
    this.limit = limit;
    this.hits = [];
  }

  checkAndConsume(nowMs) {
    const cutoff = nowMs - WINDOW_MS;
    let firstValid = 0;
    while (firstValid < this.hits.length && this.hits[firstValid] <= cutoff) {
      firstValid += 1;
    }
    if (firstValid > 0) {
      this.hits.splice(0, firstValid);
    }
    if (this.hits.length >= this.limit) {
      const oldest = this.hits[0];
      const retryAfterSec = Math.max(1, Math.ceil((oldest + WINDOW_MS - nowMs) / 1000));
      return { allowed: false, retryAfterSec };
    }
    this.hits.push(nowMs);
    return { allowed: true, retryAfterSec: 0 };
  }
}

export function createInMemoryLimiter() {
  const preAuth = new SlidingWindow(LIMITS.PRE_AUTH_REQ_PER_MIN);
  const reads = new SlidingWindow(LIMITS.READ_LIMIT_PER_MIN);
  const writeErrors = new SlidingWindow(LIMITS.WRITE_ERR_LIMIT_PER_MIN);

  return {
    consumePreAuth: (nowMs) => preAuth.checkAndConsume(nowMs),
    consumeRead: (nowMs) => reads.checkAndConsume(nowMs),
    consumeWriteError: (nowMs) => writeErrors.checkAndConsume(nowMs),
  };
}

export function getRateLimitBucketRefs(db, principalId, nowMs) {
  const utcEpochMin = Math.floor(nowMs / 60_000);
  const minuteBucketEndMs = (utcEpochMin + 1) * 60_000;

  const dt = new Date(nowMs);
  const utcDate = dt.toISOString().slice(0, 10);
  const dayBucketEndMs = Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate() + 1);

  return {
    minuteRef: db.collection(COLLECTIONS.RATE_LIMITS).doc(`${principalId}_m_${utcEpochMin}`),
    minuteBucketEndMs,
    dayRef: db.collection(COLLECTIONS.RATE_LIMITS).doc(`${principalId}_d_${utcDate}`),
    dayBucketEndMs,
  };
}

export function evaluateWriteRateLimits(minuteSnap, daySnap, bucketInfo, nowMs) {
  const minCount = minuteSnap.exists ? Number(minuteSnap.data().count) || 0 : 0;
  const dayCount = daySnap.exists ? Number(daySnap.data().count) || 0 : 0;

  if (minCount >= LIMITS.WRITE_LIMIT_PER_MIN) {
    const retryAfterSec = Math.max(1, Math.ceil((bucketInfo.minuteBucketEndMs - nowMs) / 1000));
    return { allowed: false, retryAfterSec, scope: 'minute' };
  }
  if (dayCount >= LIMITS.WRITE_LIMIT_PER_DAY) {
    const retryAfterSec = Math.max(1, Math.ceil((bucketInfo.dayBucketEndMs - nowMs) / 1000));
    return { allowed: false, retryAfterSec, scope: 'day' };
  }
  return { allowed: true, minCount, dayCount };
}

export function applyWriteRateLimitIncrements(tx, evalResult, bucketInfo, Timestamp, nowMs) {
  const nowTs = Timestamp.fromMillis(nowMs);
  tx.set(bucketInfo.minuteRef, {
    count: evalResult.minCount + 1,
    updatedAt: nowTs,
    expiresAt: Timestamp.fromMillis(bucketInfo.minuteBucketEndMs + LIMITS.MINUTE_BUCKET_GRACE_MS),
  });
  tx.set(bucketInfo.dayRef, {
    count: evalResult.dayCount + 1,
    updatedAt: nowTs,
    expiresAt: Timestamp.fromMillis(bucketInfo.dayBucketEndMs + LIMITS.DAY_BUCKET_GRACE_MS),
  });
}
