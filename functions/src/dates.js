import { LIMITS } from './constants.js';

const DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

export function getTodayInTimezone(timeZone, nowDate = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(nowDate);
  const y = parts.find((p) => p.type === 'year')?.value;
  const m = parts.find((p) => p.type === 'month')?.value;
  const d = parts.find((p) => p.type === 'day')?.value;
  if (!y || !m || !d) {
    throw new Error('timezone_format_failed');
  }
  return `${y}-${m}-${d}`;
}

export function isValidCalendarDate(dateStr) {
  if (typeof dateStr !== 'string') return false;
  const m = DATE_REGEX.exec(dateStr);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function dateToUtcMs(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function shiftDate(dateStr, deltaDays) {
  const dt = new Date(dateToUtcMs(dateStr) + deltaDays * 86_400_000);
  const y = String(dt.getUTCFullYear()).padStart(4, '0');
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function diffDays(fromStr, toStr) {
  return Math.round((dateToUtcMs(toStr) - dateToUtcMs(fromStr)) / 86_400_000);
}

export function isDateWithinWriteBounds(
  dateStr,
  timeZone,
  nowDate = new Date(),
  maxPastDays = LIMITS.WRITE_PAST_DAYS_MAX,
) {
  const today = getTodayInTimezone(timeZone, nowDate);
  const delta = diffDays(today, dateStr);
  return delta >= -maxPastDays && delta <= LIMITS.WRITE_FUTURE_DAYS_MAX;
}
