export interface GrafanaAnnotation {
  alertName: string;
  newState: string;
  prevState: string;
  /** Milliseconds. */
  time: number;
  tags?: string[];
}
