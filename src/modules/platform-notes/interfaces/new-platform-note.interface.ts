export interface NewPlatformNote {
  brandId?: string;
  userId?: string;
  text: string;
  /** Calendar day `YYYY-MM-DD` to return to the question. */
  followUpOn?: string | null;
}
