import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { AuthService } from '../../../auth/services/auth.service.js';
import { ApiCallRequest } from '../interfaces/api-call-request.interface.js';
import { ApiCallResponse } from '../interfaces/api-call-response.interface.js';

/** Seconds the cabinet token of one call lives. */
const TOKEN_SECONDS = 60;
const TIMEOUT_MS = 30_000;

/**
 * Sends a checked call to this process over loopback with a one-minute cabinet token of the admin, so it passes the
 * whole Nest chain as from the screen: guards, DTO checks, versions, events, audit with the admin as author.
 */
@Injectable()
export class AdminApiClient {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService,
  ) {}

  /** `http://127.0.0.1:PORT`: the only origin a call may reach. */
  origin(): string {
    return `http://127.0.0.1:${this.config.get<number>('port') ?? 3000}`;
  }

  async send(request: ApiCallRequest): Promise<ApiCallResponse> {
    const origin = this.origin();
    const url = new URL(request.path, origin);
    if (url.origin !== origin || url.pathname !== request.path)
      throw new Error(`api_call left the API: ${request.path}`);
    url.search = request.query.toString();
    const token = await this.auth.issueShortAccessToken(
      request.userId,
      TOKEN_SECONDS,
    );
    const hasBody = request.body !== undefined && request.method !== 'GET';
    const response = await fetch(url, {
      method: request.method,
      redirect: 'manual',
      headers: {
        Authorization: `Bearer ${token}`,
        'X-Request-Id': `ai-${randomUUID()}`,
        ...(request.method !== 'GET' && {
          'Idempotency-Key': request.idempotencyKey ?? randomUUID(),
        }),
        ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
      },
      body: hasBody ? JSON.stringify(request.body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const contentType = response.headers.get('content-type') ?? '';
    const bytes = Buffer.from(await response.arrayBuffer());
    let json: unknown = null;
    if (contentType.includes('application/json') && bytes.length) {
      try {
        json = JSON.parse(bytes.toString('utf8'));
      } catch {
        json = null;
      }
    }
    return { status: response.status, contentType, json, size: bytes.length };
  }
}
