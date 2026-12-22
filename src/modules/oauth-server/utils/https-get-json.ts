import { IncomingMessage } from 'node:http';
import { request } from 'node:https';
import { HttpsJsonResponse } from '../interfaces/https-json-response.interface.js';
import { safeLookup } from './safe-lookup.js';

/** Reads the body up to `maxBytes`; a longer body fails and the connection is dropped. */
export function readLimited(
  response: IncomingMessage,
  maxBytes: number,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    response.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        response.destroy();
        reject(new Error(`document is larger than ${maxBytes} bytes`));
        return;
      }
      chunks.push(chunk);
    });
    response.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    response.on('error', reject);
  });
}

/**
 * GET of a JSON document from a public https address on port 443: the address is checked and pinned by
 * `safeLookup`, redirects are not followed, the whole exchange is cut at `timeoutMs`.
 */
export function httpsGetJson(
  url: URL,
  { timeoutMs, maxBytes }: { timeoutMs: number; maxBytes: number },
): Promise<HttpsJsonResponse> {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        protocol: 'https:',
        hostname: url.hostname,
        port: 443,
        path: `${url.pathname}${url.search}`,
        method: 'GET',
        headers: { accept: 'application/json', 'user-agent': 'Klendo' },
        lookup: safeLookup,
        agent: false,
        timeout: timeoutMs,
      },
      (response) => {
        readLimited(response, maxBytes).then(
          (body) =>
            resolve({
              status: response.statusCode ?? 0,
              headers: response.headers,
              body,
            }),
          reject,
        );
      },
    );
    const timer = setTimeout(
      () => req.destroy(new Error(`no answer in ${timeoutMs} ms`)),
      timeoutMs,
    );
    req.on('timeout', () =>
      req.destroy(new Error(`no answer in ${timeoutMs} ms`)),
    );
    req.on('error', reject);
    req.on('close', () => clearTimeout(timer));
    req.end();
  });
}
