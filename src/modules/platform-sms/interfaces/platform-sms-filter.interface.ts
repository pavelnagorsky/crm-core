export interface PlatformSmsFilter {
  /** ISO instants, both included. */
  from: string;
  to: string;
  search?: string;
}
