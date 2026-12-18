import { PrismaForeignKeyViolation } from './interfaces/prisma-foreign-key-violation.interface.js';
import { PrismaErrorCode } from './prisma-error-codes.js';

/** True when `error` is a foreign key violation of one of `constraints`, by the constraint name. */
export function isForeignKeyViolationOf(
  error: unknown,
  constraints: readonly string[],
): boolean {
  const violation = error as PrismaForeignKeyViolation | null;
  if (violation?.code !== PrismaErrorCode.FOREIGN_KEY_VIOLATION) return false;
  const index = violation.meta?.driverAdapterError?.cause?.constraint?.index;
  return index !== undefined && constraints.includes(index);
}
