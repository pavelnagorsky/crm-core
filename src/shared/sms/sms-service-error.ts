import { SmsServiceError } from './enums/sms-service-error.enum.js';

const SERVICE_ERRORS: ReadonlySet<string> = new Set(
  Object.values(SmsServiceError),
);

/** The error as a service-level one; null for an error of one message or a passing failure. */
export function smsServiceError(
  code: string | null | undefined,
): SmsServiceError | null {
  return code && SERVICE_ERRORS.has(code) ? (code as SmsServiceError) : null;
}
