export interface XlsxSheet {
  setColumns(
    columns: readonly {
      header: string;
      key: string;
      width?: number;
      /** Excel keeps typed digits as text: no exponents, no lost leading zeros. */
      text?: boolean;
    }[],
  ): void;
  addRow(values: readonly unknown[] | Record<string, unknown>): void;
}
