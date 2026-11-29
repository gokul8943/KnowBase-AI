import { AppError } from '../../../shared/errors/AppError';

/**
 * Converts library-specific failures into safe, meaningful API errors.
 * Raw library messages are deliberately not returned to clients (they may contain paths).
 */
export const mapExtractionError = (error: unknown, format: string): AppError => {
  const message = error instanceof Error ? error.message : String(error);

  if (/password|encrypt|decrypt|wrong password/i.test(message)) {
    return new AppError(
      'PASSWORD_PROTECTED_DOCUMENT',
      `This ${format} is password-protected. Remove the password and try again.`,
      422
    );
  }

  if (/corrupt|malformed|invalid (pdf|zip|document)|bad zip|unexpected end|not a zip/i.test(message)) {
    return new AppError('CORRUPT_DOCUMENT', `This ${format} appears to be corrupted or invalid.`, 422);
  }

  return new AppError('EXTRACTION_FAILED', `Text could not be extracted from this ${format}.`, 500);
};
