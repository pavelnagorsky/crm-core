/** The parts of a Prisma unique violation that name the index, with and without the driver adapter. */
export interface PrismaUniqueViolation {
  code?: string;
  message?: string;
  meta?: {
    target?: string | string[];
    driverAdapterError?: {
      cause?: {
        originalMessage?: string;
        constraint?: { fields?: string[]; index?: string };
      };
    };
  };
}
