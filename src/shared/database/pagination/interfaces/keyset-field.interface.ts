/** One field of a keyset order, as read from a Prisma orderBy entry. */
export interface KeysetField {
  name: string;
  descending: boolean;
  nullsFirst: boolean;
  /** Only fields whose order sets `nulls` may hold NULL. */
  nullable: boolean;
}
