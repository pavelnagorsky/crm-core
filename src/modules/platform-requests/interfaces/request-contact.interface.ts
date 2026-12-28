/** A request and when we last answered in it. */
export interface RequestContact {
  id: string;
  userId: string | null;
  brandId: string | null;
  answeredAt: Date | null;
}
