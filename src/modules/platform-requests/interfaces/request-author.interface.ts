/** Whom a request belongs to; null: not known for sure. */
export interface RequestAuthor {
  userId: string | null;
  brandId: string | null;
}
