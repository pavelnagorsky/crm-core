/** The part of a Prisma foreign key violation (driver adapter) that names the constraint. */
export interface PrismaForeignKeyViolation {
  code?: string;
  meta?: {
    driverAdapterError?: { cause?: { constraint?: { index?: string } } };
  };
}
