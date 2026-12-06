/** SQLSTATE codes of PostgreSQL that the app handles. */
export const PostgresErrorCode = {
  SERIALIZATION_FAILURE: '40001',
  DEADLOCK_DETECTED: '40P01',
} as const;
