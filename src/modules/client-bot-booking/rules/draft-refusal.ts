import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { DraftRefusal } from '../enums/draft-refusal.enum.js';

const REFUSALS: Partial<Record<string, DraftRefusal>> = {
  [ErrorCode.BOOKING_SLOT_UNAVAILABLE.code]: DraftRefusal.TAKEN,
  [ErrorCode.BOOKING_NO_STAFF_AVAILABLE.code]: DraftRefusal.TAKEN,
  [ErrorCode.BOOKING_STAFF_NOT_FOUND.code]: DraftRefusal.NO_PERFORMER,
  [ErrorCode.BOOKING_SERVICE_NOT_FOUND.code]: DraftRefusal.NO_SERVICE,
  [ErrorCode.BOOKING_BUNDLE_NOT_FOUND.code]: DraftRefusal.NO_SERVICE,
  [ErrorCode.BOOKING_STAFF_CHANGED.code]: DraftRefusal.TEAM,
  [ErrorCode.BOOKING_STAFF_ASSIGNMENT_OVERLAP.code]: DraftRefusal.TAKEN,
  [ErrorCode.GROUP_SESSION_FULL.code]: DraftRefusal.TAKEN,
  [ErrorCode.GROUP_SESSION_CLOSED.code]: DraftRefusal.TAKEN,
  [ErrorCode.GROUP_SESSION_NOT_FOUND.code]: DraftRefusal.TAKEN,
  [ErrorCode.GROUP_SESSION_CONCURRENT_UPDATE.code]: DraftRefusal.TAKEN,
  [ErrorCode.PRICE_CHANGED.code]: DraftRefusal.PRICE,
  [ErrorCode.CLIENT_BANNED.code]: DraftRefusal.BANNED,
  [ErrorCode.ONLINE_BOOKING_UNAVAILABLE.code]: DraftRefusal.CLOSED,
  [ErrorCode.BOOKING_NOT_AVAILABLE.code]: DraftRefusal.CLOSED,
  [ErrorCode.CLIENT_BOT_VISIT_LIMIT.code]: DraftRefusal.LIMIT,
  [ErrorCode.BOOKING_GROUP_CLIENT_EXISTS.code]: DraftRefusal.ALREADY_THERE,
  [ErrorCode.CERTIFICATE_NOT_USABLE.code]: DraftRefusal.CERTIFICATE,
  [ErrorCode.BOOKING_CLIENT_CHANGE_DEADLINE_PASSED.code]: DraftRefusal.LATE,
  [ErrorCode.BOOKING_CLIENT_ACTION_UNAVAILABLE.code]: DraftRefusal.LATE,
  [ErrorCode.BOOKING_CONCURRENT_UPDATE.code]: DraftRefusal.CHANGED,
};

/** What a refusal of the booking means for the person; null: a failure, not a rule. */
export function draftRefusal(error: unknown): DraftRefusal | null {
  return error instanceof AppException
    ? (REFUSALS[error.errorCode] ?? null)
    : null;
}
