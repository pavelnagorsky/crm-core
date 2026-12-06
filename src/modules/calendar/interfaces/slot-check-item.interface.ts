/** A booking item to check before it is written; `id` when the item already exists. */
export interface SlotCheckItem {
  id?: string;
  staffId: string;
  startAt: Date;
  endAt: Date;
}
