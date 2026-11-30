/**
 * Security Utilities
 * Provides input sanitization, regex escaping, and security hardening helpers.
 */

/**
 * Escapes special characters in a user-provided string to prevent Regular Expression Denial of Service (ReDoS)
 * and regex injection attacks when constructing dynamic RegExp objects or MongoDB $regex queries.
 */
export function escapeRegex(input: string): string {
  if (!input || typeof input !== 'string') return '';
  return input.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
}

/**
 * Truncates and sanitizes search queries to prevent algorithmic complexity attacks.
 */
export function sanitizeSearchQuery(input: unknown, maxLength: number = 100): string {
  if (typeof input !== 'string') return '';
  const trimmed = input.trim().slice(0, maxLength);
  return escapeRegex(trimmed);
}
