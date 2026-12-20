import { SlotConflictReason } from '../enums/slot-conflict-reason.enum.js';

/** An item whose staff member is busy, and with what. */
export interface StaffTimeConflict<T> {
  item: T;
  reason: SlotConflictReason;
  /** The service or the title of the block; null for a block without a title. */
  label: string | null;
}
