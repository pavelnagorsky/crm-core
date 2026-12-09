/** Clients of each list tab under the same filters, on one day. */
export interface ClientSegmentCounts {
  all: number;
  new: number;
  regular: number;
  oneTime: number;
  sleeping: number;
  gone: number;
  birthdaysWeek: number;
  birthdaysMonth: number;
  noVisits: number;
}
