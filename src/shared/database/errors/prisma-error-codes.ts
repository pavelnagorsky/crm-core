export const PrismaErrorCode = {
  UNIQUE_CONSTRAINT_VIOLATION: 'P2002',
  FOREIGN_KEY_VIOLATION: 'P2003',
  RECORD_NOT_FOUND: 'P2025',
  /** A raw query failed: the PostgreSQL code is in `meta.driverAdapterError.cause.originalCode`. */
  RAW_QUERY_FAILED: 'P2010',
  /** A write conflict or a deadlock of a model query. */
  TRANSACTION_CONFLICT: 'P2034',
} as const;
