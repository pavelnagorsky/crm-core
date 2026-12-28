export interface GrafanaQueryResponse {
  results?: Record<
    string,
    { error?: string; frames?: { data: { values: unknown[][] } }[] }
  >;
}
