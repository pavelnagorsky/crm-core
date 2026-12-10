/** A cell of a report sheet: numbers stay numbers so Excel can sum them, null is an empty cell. */
export type ReportCell = string | number | null;

/** One titled table of a report sheet: a title row, a header row and the rows. */
export interface ReportBlock {
  title: string;
  header: readonly string[];
  rows: readonly (readonly ReportCell[])[];
}
