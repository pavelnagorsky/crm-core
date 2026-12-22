import {
  Controller,
  Delete,
  Get,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Response } from 'express';
import { SkipRateLimit } from '../../../shared/decorators/skip-rate-limit.decorator.js';
import { McpHostGuard } from '../../oauth-server/guards/mcp-host.guard.js';
import { McpAuthGuard } from '../guards/mcp-auth.guard.js';
import { McpOriginGuard } from '../guards/mcp-origin.guard.js';
import type { McpRequest } from '../interfaces/mcp-request.interface.js';
import { McpProtocolService } from '../services/mcp-protocol.service.js';

/**
 * `POST https://mcp.klendo.by/` (nginx maps it to `/mcp`). The IP limit of the API is lifted: ChatGPT and Claude
 * call from shared addresses; the tools have their own limits per connection.
 */
@ApiExcludeController()
@Controller('mcp')
@UseGuards(McpHostGuard)
@SkipRateLimit()
export class McpController {
  constructor(private readonly protocol: McpProtocolService) {}

  @Post()
  @UseGuards(McpOriginGuard, McpAuthGuard)
  async post(
    @Req() request: McpRequest,
    @Res() response: Response,
  ): Promise<void> {
    await this.protocol.handle(request, response, request.mcp!);
  }

  /** No sessions and no server-to-client stream. */
  @Get()
  @Delete()
  notAllowed(@Res() response: Response): void {
    response
      .status(HttpStatus.METHOD_NOT_ALLOWED)
      .setHeader('Allow', 'POST')
      .json({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Method not allowed.' },
        id: null,
      });
  }
}
