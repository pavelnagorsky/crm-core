import { XlsxColumn } from '../../xlsx/interfaces/xlsx-column.interface.js';

/** A list exported as one table, read page by page in the list order. */
export interface ExportTableOptions<
  TItem,
  TRow extends Record<string, unknown>,
> {
  /** The file is `${basename}-YYYY-MM-DD.xlsx`, the day being today in `timezone`. */
  basename: string;
  sheet: string;
  /** UTC when absent. */
  timezone?: string;
  columns: readonly XlsxColumn<TRow>[];
  /** Up to `take` items that follow `after` in the list order; `after` is null for the first page. */
  page(after: TItem | null, take: number): Promise<TItem[]>;
  /** The rows of one page; an item may give several rows. */
  mapRows(items: TItem[]): TRow[] | Promise<TRow[]>;
}
