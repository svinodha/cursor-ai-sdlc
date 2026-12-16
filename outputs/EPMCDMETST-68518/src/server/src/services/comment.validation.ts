import { MAX_REJECTION_COMMENT_LENGTH } from '../../../shared/types';
import { ValidationError } from '../errors';

/**
 * Validates and normalizes an optional rejection comment:
 * - undefined or null -> null
 * - non-string -> 400 INVALID_COMMENT_TYPE
 * - leading/trailing whitespace trimmed first (confirmed Stage 3 decision, F-7)
 * - empty after trim -> null
 * - length > 500 after trim -> 400 COMMENT_TOO_LONG
 */
export function validateAndNormalizeComment(rawComment: unknown): string | null {
  if (rawComment === undefined || rawComment === null) {
    return null;
  }

  if (typeof rawComment !== 'string') {
    throw new ValidationError(
      'INVALID_COMMENT_TYPE',
      'Rejection comment must be a string or null.',
    );
  }

  const trimmed = rawComment.trim();
  if (trimmed.length === 0) {
    return null;
  }

  if (trimmed.length > MAX_REJECTION_COMMENT_LENGTH) {
    throw new ValidationError(
      'COMMENT_TOO_LONG',
      `Rejection comment must not exceed ${MAX_REJECTION_COMMENT_LENGTH} characters after trimming.`,
      {
        maxLength: MAX_REJECTION_COMMENT_LENGTH,
        actualLength: trimmed.length,
      },
    );
  }

  return trimmed;
}
