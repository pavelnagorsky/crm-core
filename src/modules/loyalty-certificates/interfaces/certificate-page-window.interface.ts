/** A page window; no window for an export. */
export interface PageWindow {
  page: number;
  pageSize: number;
  isExport?: boolean;
}
