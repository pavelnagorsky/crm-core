import { IncomingHttpHeaders } from 'node:http';

/** A request of a provider to us, untouched: signatures are made over the raw bytes. */
export interface ProviderRequest {
  body: Buffer;
  headers: IncomingHttpHeaders;
}
