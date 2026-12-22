import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Res,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Response } from 'express';
import { SkipRateLimit } from '../../../shared/decorators/skip-rate-limit.decorator.js';
import { StrictRateLimit } from '../../../shared/decorators/strict-rate-limit.decorator.js';
import { OAuthExceptionFilter } from '../filters/oauth-exception.filter.js';
import { McpHostGuard } from '../../../shared/guards/mcp-host.guard.js';
import { OAuthAuthorizeService } from '../services/oauth-authorize.service.js';
import { OAuthTokenService } from '../services/oauth-token.service.js';

/** `GET /oauth/authorize` and `POST /oauth/token` of the MCP host: RFC answers without `BaseResponseDto`. */
@ApiExcludeController()
@Controller('mcp/oauth')
@UseGuards(McpHostGuard)
@UseFilters(OAuthExceptionFilter)
export class OAuthEndpointsController {
  constructor(
    private readonly authorizeService: OAuthAuthorizeService,
    private readonly tokens: OAuthTokenService,
  ) {}

  // Opened in the person's browser and needs no login: each new `client_id` downloads a metadata document, so the
  // limit is the strict one, as for registration.
  @Get('authorize')
  @StrictRateLimit()
  async authorize(
    @Query() query: Record<string, unknown>,
    @Res() res: Response,
  ): Promise<void> {
    const location = await this.authorizeService.authorize(query);
    res.setHeader('Cache-Control', 'no-store');
    res.redirect(HttpStatus.FOUND, location);
  }

  @Post('token')
  @HttpCode(HttpStatus.OK)
  // Agents of many people refresh tokens from the same cloud addresses: an IP limit would cut off strangers.
  @SkipRateLimit()
  async token(
    @Body() body: Record<string, unknown>,
    @Res() res: Response,
  ): Promise<void> {
    const tokens = await this.tokens.exchange(body ?? {});
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.status(HttpStatus.OK).json(tokens);
  }
}
