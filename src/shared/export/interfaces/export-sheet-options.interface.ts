import ExcelJS from 'exceljs';

/** A one-sheet export of any layout, read page by page in the list order. */
export interface ExportSheetOptions<TItem> {
  /** Download name, including `.xlsx`. */
  filename: string;
  sheet: string;
  /** Cell styles (fonts, fills, borders); plain tables go without them. */
  styles?: boolean;
  /** Up to `take` items that follow `after` in the list order; `after` is null for the first page. */
  page(after: TItem | null, take: number): Promise<TItem[]>;
  /** Writes and commits the rows of one page. `first` marks the first page, also an empty one. */
  write(
    worksheet: ExcelJS.Worksheet,
    items: TItem[],
    first: boolean,
  ): void | Promise<void>;
  /** Rows after the last page. */
  end?(worksheet: ExcelJS.Worksheet): void;
}
