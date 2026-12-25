import { PrismaUniqueViolation } from './interfaces/prisma-unique-violation.interface.js';
import { PrismaErrorCode } from './prisma-error-codes.js';

/**
 * True when `error` is a unique violation of the index on `field`; `index` is its name: a partial index is reported by
 * the name, and some errors carry only the message. Another unique index of the same table is not it.
 */
export function isUniqueViolationOf(
  error: unknown,
  field: string,
  index: string,
): boolean {
  const violation = error as PrismaUniqueViolation | null;
  if (violation?.code !== PrismaErrorCode.UNIQUE_CONSTRAINT_VIOLATION)
    return false;
  const cause = violation.meta?.driverAdapterError?.cause;
  const target =
    violation.meta?.target ??
    cause?.constraint?.fields ??
    cause?.constraint?.index;
  if (target)
    return (Array.isArray(target) ? target : [target]).some(
      (part) => part.includes(field) || part === index,
    );
  return [cause?.originalMessage, violation.message].some((text) =>
    text?.includes(index),
  );
}
