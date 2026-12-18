/** A weekday in the audit journal: «10:00»-«24:00», or null both when closed. */
export interface AuditHoursDay {
  weekday: number;
  open: string | null;
  close: string | null;
}
