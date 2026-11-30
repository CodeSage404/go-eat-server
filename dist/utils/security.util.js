"use strict";
/**
 * Security Utilities
 * Provides input sanitization, regex escaping, and security hardening helpers.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.escapeRegex = escapeRegex;
exports.sanitizeSearchQuery = sanitizeSearchQuery;
/**
 * Escapes special characters in a user-provided string to prevent Regular Expression Denial of Service (ReDoS)
 * and regex injection attacks when constructing dynamic RegExp objects or MongoDB $regex queries.
 */
function escapeRegex(input) {
    if (!input || typeof input !== 'string')
        return '';
    return input.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
}
/**
 * Truncates and sanitizes search queries to prevent algorithmic complexity attacks.
 */
function sanitizeSearchQuery(input, maxLength = 100) {
    if (typeof input !== 'string')
        return '';
    const trimmed = input.trim().slice(0, maxLength);
    return escapeRegex(trimmed);
}
