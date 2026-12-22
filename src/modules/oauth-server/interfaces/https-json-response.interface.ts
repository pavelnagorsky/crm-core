import { IncomingHttpHeaders } from 'node:http';

export interface HttpsJsonResponse {
  status: number;
  headers: IncomingHttpHeaders;
  body: string;
}
