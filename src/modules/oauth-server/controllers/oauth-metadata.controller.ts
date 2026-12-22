import { Controller, Get, Res, UseFilters, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Response } from 'express';
import { SkipRateLimit } from '../../../shared/decorators/skip-rate-limit.decorator.js';
import { OAuthExceptionFilter } from '../filters/oauth-exception.filter.js';
import { McpHostGuard } from '../../../shared/guards/mcp-host.guard.js';
import { McpUrls } from '../services/mcp-urls.service.js';

/**
 * Metadata of the MCP host: protected resource (RFC 9728) and authorization server (RFC 8414). On the MCP subdomain
 * nginx maps `/.well-known/...` to `/mcp/.well-known/...`. Locally the server lives at `http://localhost:3000/mcp`,
 * and clients look for `/.well-known/<kind>/mcp`: those are the two aliases.
 */
@ApiExcludeController()
@Controller()
@UseGuards(McpHostGuard)
@UseFilters(OAuthExceptionFilter)
@SkipRateLimit()
export class OAuthMetadataController {
  constructor(private readonly urls: McpUrls) {}

  @Get([
    'mcp/.well-known/oauth-protected-resource',
    '.well-known/oauth-protected-resource/mcp',
  ])
  protectedResource(@Res() res: Response): void {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      resource: this.urls.publicUrl,
      authorization_servers: [this.urls.publicUrl],
      bearer_methods_supported: ['header'],
      resource_name: 'Klendo',
    });
  }

  @Get([
    'mcp/.well-known/oauth-authorization-server',
    '.well-known/oauth-authorization-server/mcp',
  ])
  authorizationServer(@Res() res: Response): void {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      issuer: this.urls.publicUrl,
      authorization_endpoint: this.urls.endpoint('authorize'),
      token_endpoint: this.urls.endpoint('token'),
      registration_endpoint: this.urls.endpoint('register'),
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    });
  }
}
