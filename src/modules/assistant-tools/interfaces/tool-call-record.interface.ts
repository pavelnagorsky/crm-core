/** One row of the call log, written by `ToolExecutor`. */
export interface ToolCallRecord {
  connectionId: string | null;
  userId: string;
  /** Empty for PLATFORM: its calls never reach the daily totals. */
  brandId?: string;
  clientName: string;
  tool: string;
  ok: boolean;
  errorCode?: string;
  targetId?: string;
  details?: string;
  durationMs: number;
}
