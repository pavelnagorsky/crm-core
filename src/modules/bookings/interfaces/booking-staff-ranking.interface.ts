import { StaffRankCandidate } from './staff-rank-candidate.interface.js';

/** Prices and ranking of the "any staff" candidates of one visit, from one price book. */
export interface BookingStaffRanking {
  /** Price of the item at `index` by the staff member, minor units. */
  price: (index: number, staffId: string) => number;
  /** Staff ids of the group, best first, by the location rule. */
  rank: (
    group: Pick<StaffRankCandidate, 'id' | 'busy'>[],
    priceOf: (staffId: string) => number,
    preferredStaffId: string | undefined,
  ) => string[];
}
