// Pure domain timestamp utilities — zero I/O, no Date.now() in domain logic
// Inject `now: Date` as parameter for determinism (Pure Domain Core invariant)

/**
 * Format a Date object to ISO string (local timezone)
 * @param {Date} date - Date to format
 * @returns {string} ISO format string
 */
export function formatDate(date) {
  if (!(date instanceof Date)) return String(date);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}
${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}:${String(date.getSeconds()).padStart(2, '0')}`;
}

/**
 * Get UTC ISO timestamp string
 * @param {Date} [date] - Optional date, defaults to now
 * @returns {string} UTC ISO timestamp
 */
export function getUtcTimestamp(date = new Date()) {
  return date.toISOString();
}

/**
 * Calculate relative time difference in human-readable format
 * @param {Date|number} from - Start time (Date or timestamp ms)
 * @param {Date|number} to - End time (Date or timestamp ms)
 * @returns {string} Relative time description
 */
export function relativeTime(from, to) {
  const fromMs = typeof from === 'number' ? from : from.getTime();
  const toMs = typeof to === 'number' ? to : to.getTime();
  const diffMs = toMs - fromMs;
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHour = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHour / 24);

  if (diffDay > 0) return `${diffDay} day${diffDay > 1 ? 's' : ''} ago`;
  if (diffHour > 0) return `${diffHour} hour${diffHour > 1 ? 's' : ''} ago`;
  if (diffMin > 0) return `${diffMin} minute${diffMin > 1 ? 's' : ''} ago`;
  if (diffSec > 0) return `${diffSec} second${diffSec > 1 ? 's' : ''} ago`;
  return 'just now';
}

/**
 * Normalize a value to always return a Date object (pure function, no side effects)
 * @param {*} value - Any value
 * @returns {Date} A Date object (current time if value is null/undefined/invalid)
 */
export function ensureDate(value) {
  if (value instanceof Date) return value;
  if (value === null || value === undefined) return new Date();
  const num = Number(value);
  if (!isNaN(num)) return new Date(num);
  return new Date();
}