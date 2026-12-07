/** What the audit helpers read from the template root. */
export interface AuditRenderRoot {
  payload: unknown;
  lang: string;
  /** IANA zone of the log's location; instants are shown on its clock. */
  timezone: string;
}
