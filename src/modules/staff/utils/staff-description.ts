import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { sanitizeRichHtml } from '../../../shared/html/sanitize-rich-html.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';

const STAFF_DESCRIPTION_MAX_LENGTH = 2_000;

/** The card description as stored: sanitized rich HTML, null when empty; undefined keeps the current one. */
export function normalizeStaffDescription(
  value: string | null | undefined,
): string | null | undefined {
  if (value == null) return value;
  const html = sanitizeRichHtml(value);
  if (!html) return null;
  if (html.length > STAFF_DESCRIPTION_MAX_LENGTH) {
    throw new AppException(
      ErrorCode.VALIDATION_ERROR,
      HttpStatus.BAD_REQUEST,
    );
  }
  return html;
}
