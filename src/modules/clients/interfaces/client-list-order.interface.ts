import { Prisma } from '@prisma/client';

/** The order column of the client list: its SQL, its type for the export cursor, direction. */
export interface ClientListOrder {
  key: Prisma.Sql;
  kind: 'text' | 'timestamp' | 'int' | 'decimal';
  descending: boolean;
}
