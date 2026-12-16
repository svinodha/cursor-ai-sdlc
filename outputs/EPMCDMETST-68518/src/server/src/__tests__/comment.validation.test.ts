import { describe, expect, it } from 'vitest';
import { MAX_REJECTION_COMMENT_LENGTH } from '../../../shared/types';
import { ValidationError } from '../errors';
import { validateAndNormalizeComment } from '../services/comment.validation';

describe('validateAndNormalizeComment', () => {
  it('returns null for undefined, null, empty string, and whitespace-only strings', () => {
    expect(validateAndNormalizeComment(undefined)).toBeNull();
    expect(validateAndNormalizeComment(null)).toBeNull();
    expect(validateAndNormalizeComment('')).toBeNull();
    expect(validateAndNormalizeComment('   \n\t  ')).toBeNull();
  });

  it('trims leading and trailing whitespace on non-empty comments', () => {
    expect(validateAndNormalizeComment('  Budget freeze  ')).toBe('Budget freeze');
  });

  it('accepts a comment of exactly 500 characters after trimming', () => {
    const exact500 = 'a'.repeat(MAX_REJECTION_COMMENT_LENGTH);
    expect(validateAndNormalizeComment(exact500)).toBe(exact500);
    expect(validateAndNormalizeComment(`   ${exact500}   `)).toBe(exact500);
  });

  it('throws ValidationError COMMENT_TOO_LONG when trimmed length exceeds 500', () => {
    const over500 = 'a'.repeat(MAX_REJECTION_COMMENT_LENGTH + 1);
    expect(() => validateAndNormalizeComment(over500)).toThrow(ValidationError);
    try {
      validateAndNormalizeComment(over500);
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError);
      expect((err as ValidationError).code).toBe('COMMENT_TOO_LONG');
      expect((err as ValidationError).statusCode).toBe(400);
    }
  });

  it('throws ValidationError INVALID_COMMENT_TYPE for non-string values', () => {
    for (const invalid of [123, true, {}, []]) {
      expect(() => validateAndNormalizeComment(invalid)).toThrow(ValidationError);
      try {
        validateAndNormalizeComment(invalid);
      } catch (err) {
        expect((err as ValidationError).code).toBe('INVALID_COMMENT_TYPE');
        expect((err as ValidationError).statusCode).toBe(400);
      }
    }
  });
});
