import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IFrontendConfig } from '../../../config/interfaces/frontend-config.interface.js';
import { IMcpConfig } from '../../../config/interfaces/mcp-config.interface.js';
import {
  ADMIN_AI_AGENTS_PATH,
  CONSENT_SCREEN_PATH,
} from '../constants/oauth.constants.js';
import { normalizeResource } from '../utils/normalize-resource.js';

/** Addresses of the MCP host (issuer, resource, endpoints) and the cabinet screens the flow leads to. */
@Injectable()
export class McpUrls {
  /** `https://mcp.klendo.by`; locally `http://localhost:3000/mcp`. Issuer, resource and token audience. */
  readonly publicUrl: string;
  private readonly domain: string;

  constructor(config: ConfigService) {
    const mcp = config.getOrThrow<IMcpConfig>('mcp');
    const publicUrl = normalizeResource(mcp.publicUrl);
    if (!publicUrl) throw new Error('MCP_PUBLIC_URL is not an http(s) address');
    this.publicUrl = publicUrl;
    this.domain = config
      .getOrThrow<IFrontendConfig>('frontend')
      .domain.replace(/\/+$/, '');
  }

  get resourceMetadataUrl(): string {
    return `${this.publicUrl}/.well-known/oauth-protected-resource`;
  }

  endpoint(path: 'authorize' | 'token' | 'register'): string {
    return `${this.publicUrl}/oauth/${path}`;
  }

  /** Consent screen with the request id in the fragment: it stays out of logs and `Referer`. */
  consentScreen(requestId: string): string {
    return `${this.domain}${CONSENT_SCREEN_PATH}#request=${encodeURIComponent(requestId)}`;
  }

  /** Consent screen showing «Подключение не удалось» for a program we cannot redirect back to. */
  consentError(): string {
    return `${this.domain}${CONSENT_SCREEN_PATH}#error=invalid_request`;
  }

  adminAiAgents(): string {
    return `${this.domain}${ADMIN_AI_AGENTS_PATH}`;
  }
}
