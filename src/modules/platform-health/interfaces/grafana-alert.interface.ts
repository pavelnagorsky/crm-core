export interface GrafanaAlert {
  /** «Alerting», «Alerting (NoData)», «Pending», «Normal (Error)»... */
  state: string;
  activeAt?: string;
  labels?: Record<string, string>;
}
