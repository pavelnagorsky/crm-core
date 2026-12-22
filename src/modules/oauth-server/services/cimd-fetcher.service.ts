import { Injectable } from '@nestjs/common';
import { isIP } from 'node:net';
import { AppCacheService } from '../../../shared/cache/app-cache.service.js';
import { CIMD_DOCUMENT_CACHE } from '../cache/cimd-document.cache.js';
import {
  CIMD_MAX_BYTES,
  CIMD_MAX_CACHE_MS,
  CIMD_TIMEOUT_MS,
  CLIENT_ID_MAX_LENGTH,
  CLIENT_NAME_MAX_LENGTH,
} from '../constants/oauth.constants.js';
import { CimdDocument } from '../interfaces/cimd-document.interface.js';
import { HttpsJsonResponse } from '../interfaces/https-json-response.interface.js';
import { httpsGetJson } from '../utils/https-get-json.js';
import { isAllowedRedirectUri } from '../utils/redirect-url.js';

/** Seconds of `max-age` the document allows, 0 for no-store, no-cache or none. */
function cacheMs(headers: HttpsJsonResponse['headers']): number {
  const value = String(headers['cache-control'] ?? '').toLowerCase();
  if (/no-store|no-cache|private/.test(value)) return 0;
  const maxAge = /max-age=(\d+)/.exec(value);
  return maxAge ? Math.min(Number(maxAge[1]) * 1000, CIMD_MAX_CACHE_MS) : 0;
}

/**
 * Client ID Metadata Documents: the program's `client_id` is an https address of a JSON document about itself. The
 * download goes only to a public address (checked and pinned in one DNS step), port 443, without redirects, within
 * 5 seconds and 64 KB.
 */
@Injectable()
export class CimdFetcher {
  constructor(private readonly cache: AppCacheService) {}

  /** The checked document; throws when the address, the download or the document is not acceptable. */
  async fetch(clientId: string): Promise<CimdDocument> {
    const url = CimdFetcher.parseClientId(clientId);
    return this.cache.getOrLoad(CIMD_DOCUMENT_CACHE, { url: clientId }, () =>
      this.download(url, clientId),
    );
  }

  /** https on port 443 with a host name and a path, no credentials, no fragment, no IP literal. */
  static parseClientId(clientId: string): URL {
    if (clientId.length > CLIENT_ID_MAX_LENGTH)
      throw new Error('client_id is too long');
    const url = new URL(clientId);
    if (url.protocol !== 'https:') throw new Error('client_id is not https');
    if (url.port && url.port !== '443')
      throw new Error('client_id is not on port 443');
    if (url.username || url.password || url.hash)
      throw new Error('client_id has credentials or a fragment');
    if (url.pathname === '/' || !url.pathname)
      throw new Error('client_id has no path');
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (isIP(host)) throw new Error('client_id host is an IP address');
    return url;
  }

  private async download(url: URL, clientId: string): Promise<CimdDocument> {
    const response = await httpsGetJson(url, {
      timeoutMs: CIMD_TIMEOUT_MS,
      maxBytes: CIMD_MAX_BYTES,
    });
    return CimdFetcher.check(response, clientId, Date.now());
  }

  /**
   * Status 200, JSON, `client_id` equal to the address, a name and redirect addresses that pass the same rule as
   * registration: https, or http to the loopback address.
   */
  static check(
    response: HttpsJsonResponse,
    clientId: string,
    now: number,
  ): CimdDocument {
    if (response.status !== 200)
      throw new Error(`metadata document answered ${response.status}`);
    const type = String(response.headers['content-type'] ?? '').toLowerCase();
    if (!type.startsWith('application/json'))
      throw new Error('metadata document is not application/json');
    const document: unknown = JSON.parse(response.body);
    if (!document || typeof document !== 'object')
      throw new Error('metadata document is not an object');
    const fields = document as Record<string, unknown>;
    if (fields.client_id !== clientId)
      throw new Error('client_id of the document differs from its address');
    const name =
      typeof fields.client_name === 'string' ? fields.client_name.trim() : '';
    if (!name) throw new Error('metadata document has no client_name');
    const redirectUris = fields.redirect_uris;
    if (
      !Array.isArray(redirectUris) ||
      !redirectUris.length ||
      !redirectUris.every((uri) => typeof uri === 'string')
    )
      throw new Error('metadata document has no redirect_uris');
    if (!redirectUris.every(isAllowedRedirectUri))
      throw new Error(
        'metadata document has a redirect_uris entry that is not allowed',
      );
    return {
      clientId,
      clientName: name.slice(0, CLIENT_NAME_MAX_LENGTH),
      redirectUris: redirectUris as string[],
      expiresAt: now + cacheMs(response.headers),
    };
  }
}
