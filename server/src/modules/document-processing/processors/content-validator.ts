import { config } from '../../../config';
import { AppError } from '../../../shared/errors/AppError';

export interface ContentValidationInput {
  text: string;
  extension: string;
  pageCount?: number;
}

/**
 * Rejects unusable or oversized extractions with stable error codes. Scanned PDFs are
 * reported as REQUIRES_OCR; OCR itself is intentionally out of scope for Phase 4.
 */
export const validateExtractedContent = ({
  text,
  extension,
  pageCount,
}: ContentValidationInput): void => {
  const isPdf = extension.toLowerCase() === 'pdf';
  const length = text.length;

  if (length === 0 || text.trim().length === 0) {
    if (isPdf) {
      throw new AppError(
        'REQUIRES_OCR',
        'This PDF has no extractable text. It may be scanned or image-only and requires OCR.',
        422
      );
    }
    throw new AppError('EMPTY_DOCUMENT', 'The document does not contain any readable text.', 422);
  }

  if (length > config.processing.maxExtractedTextLength) {
    throw new AppError(
      'EXTRACTED_TEXT_TOO_LARGE',
      `The extracted text exceeds the maximum limit of ${config.processing.maxExtractedTextLength} characters.`,
      413
    );
  }

  const minimum = config.processing.minExtractedTextLength;
  if (length < minimum) {
    if (isPdf && pageCount && pageCount > 0 && length < pageCount * config.processing.minPdfTextCharsPerPage) {
      throw new AppError(
        'REQUIRES_OCR',
        'This PDF contains too little readable text. It may be scanned or image-only and requires OCR.',
        422
      );
    }
    throw new AppError(
      'CONTENT_TOO_SMALL',
      `The extracted text is unexpectedly small (fewer than ${minimum} characters).`,
      422
    );
  }
};
