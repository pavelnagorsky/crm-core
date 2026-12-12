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
  /** Of `noVisits`, the clients brought by an import: no visit in Klendo yet. */
  importedNoVisits: number;
}
