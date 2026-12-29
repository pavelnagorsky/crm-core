/** What the provider expects to hear back. */
export interface ProviderReply {
  status: number;
  body: string;
  contentType: string;
}
