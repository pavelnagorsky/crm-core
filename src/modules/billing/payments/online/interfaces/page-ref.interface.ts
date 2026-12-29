/** What the state of a page is asked by. */
export interface PageRef {
  ref: string;
  /** As the provider granted, maybe sooner than we asked. */
  expiresAt: Date;
}
