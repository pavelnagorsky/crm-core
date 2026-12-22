import {
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  AiAccessLevel,
  AiConnectionKind,
  Location,
  UserRole,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { hasRequiredPermissions } from '../../access/utils/has-required-permissions.js';
import { LocationService } from '../../location/services/location.service.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ASSISTANT_TOOLS } from '../constants/assistant-tools.token.js';
import {
  TOOL_ERROR_MESSAGES,
  TOOL_TEXT,
} from '../constants/tool-error-messages.js';
import { ToolAudience } from '../enums/tool-audience.enum.js';
import { ToolKind } from '../enums/tool-kind.enum.js';
import { ToolLocations } from '../enums/tool-locations.enum.js';
import { AssistantTool } from '../interfaces/assistant-tool.interface.js';
import { ToolContext } from '../interfaces/tool-context.interface.js';
import { ToolResult } from '../interfaces/tool-result.interface.js';
import { toolError } from '../utils/tool-result.js';
import { ToolCallLogService } from './tool-call-log.service.js';
import { ToolRateLimiter } from './tool-rate-limiter.service.js';

const RU_ERRORS = z.locales.ru().localeError;

/**
 * The one path of every tool call, whatever the channel: visible to the context -> input -> permissions -> limits ->
 * run -> call log -> error text. Tools know nothing about MCP, OAuth, limits or the log.
 */
@Injectable()
export class ToolExecutor {
  private readonly logger = new Logger(ToolExecutor.name);
  private readonly tools: ReadonlyMap<string, AssistantTool>;

  constructor(
    @Inject(ASSISTANT_TOOLS) tools: AssistantTool[],
    private readonly locations: LocationService,
    private readonly limiter: ToolRateLimiter,
    private readonly log: ToolCallLogService,
  ) {
    this.tools = new Map(tools.map((tool) => [tool.name, tool]));
  }

  /** Tools the context may call: its audience, and write tools only on a WRITE connection. */
  visible(ctx: ToolContext): AssistantTool[] {
    return [...this.tools.values()].filter((tool) => this.isVisible(tool, ctx));
  }

  async execute(
    name: string,
    rawInput: unknown,
    ctx: ToolContext,
  ): Promise<ToolResult> {
    const tool = this.tools.get(name);
    if (!tool || !this.isVisible(tool, ctx))
      return toolError(TOOL_TEXT.unknownTool, 'UNKNOWN_TOOL');

    const started = Date.now();
    const result = await this.run(tool, rawInput ?? {}, ctx);
    await this.log.record({
      connectionId: ctx.connectionId,
      brandId: ctx.brandId,
      clientName: ctx.clientName,
      tool: tool.name,
      ok: !result.isError,
      errorCode: result.isError
        ? (result.errorCode ?? 'TOOL_ERROR')
        : undefined,
      targetId: result.targetId,
      details: result.details,
      durationMs: Date.now() - started,
    });
    return result;
  }

  private isVisible(tool: AssistantTool, ctx: ToolContext): boolean {
    if (tool.kind === ToolKind.WRITE && ctx.level !== AiAccessLevel.WRITE)
      return false;
    if (tool.audience === ToolAudience.PLATFORM)
      return (
        ctx.kind === AiConnectionKind.PLATFORM &&
        ctx.user.role === UserRole.ADMIN
      );
    return ctx.kind === AiConnectionKind.BRAND;
  }

  private async run(
    tool: AssistantTool,
    rawInput: unknown,
    ctx: ToolContext,
  ): Promise<ToolResult> {
    const parsed = tool.input.safeParse(rawInput, { error: RU_ERRORS });
    if (!parsed.success) {
      const lines = parsed.error.issues.map(
        (issue) => `${issue.path.join('.') || 'вход'}: ${issue.message}`,
      );
      return toolError(
        `${TOOL_TEXT.invalidInput}. ${lines.join('; ')}.`,
        'INVALID_INPUT',
      );
    }
    const input = parsed.data;

    const named = this.namedLocation(input);
    if (named && !ctx.locationIds.includes(named))
      return toolError(
        TOOL_TEXT.locationNotConnected,
        'LOCATION_NOT_CONNECTED',
      );
    const many = tool.locations === ToolLocations.MANY;
    const locationId =
      named ??
      (!many && ctx.locationIds.length === 1 ? ctx.locationIds[0] : undefined);

    const readableLocationIds = this.readableLocations(tool, ctx, locationId);
    if (!this.allowed(tool, ctx, locationId, readableLocationIds))
      return !locationId && !many && ctx.locationIds.length > 1
        ? toolError(TOOL_TEXT.locationRequired, 'LOCATION_REQUIRED')
        : toolError(TOOL_TEXT.forbidden, 'FORBIDDEN');

    const refusal = await this.limiter.refusal(tool, ctx);
    if (refusal) return toolError(refusal, 'RATE_LIMITED');

    const callId = randomUUID();
    try {
      let location: Location | undefined;
      if (locationId) location = await this.locations.findById(locationId);
      return await tool.run(input, { ...ctx, location, readableLocationIds });
    } catch (error) {
      return this.translate(error, tool.name, callId);
    }
  }

  /** Where the person has the tool's permissions: the one location of the call, or every connected one for MANY. */
  private readableLocations(
    tool: AssistantTool,
    ctx: ToolContext,
    locationId: string | undefined,
  ): string[] {
    if (tool.audience === ToolAudience.PLATFORM) return [];
    if (tool.locations === ToolLocations.MANY)
      return ctx.locationIds.filter((id) => this.holds(tool, ctx, id));
    return locationId && this.holds(tool, ctx, locationId) ? [locationId] : [];
  }

  private holds(tool: AssistantTool, ctx: ToolContext, locationId?: string) {
    return hasRequiredPermissions(ctx.user, tool.permissions, {
      brandId: ctx.brandId,
      locationId,
    });
  }

  /**
   * A platform tool needs the live ADMIN role, already checked by `isVisible`: its calls go through the API with the
   * admin's own token and every route checks its permissions. A MANY tool without a named location passes when the
   * permissions hold in the brand or any connected location.
   */
  private allowed(
    tool: AssistantTool,
    ctx: ToolContext,
    locationId: string | undefined,
    readableLocationIds: readonly string[],
  ): boolean {
    if (tool.audience === ToolAudience.PLATFORM) return true;
    if (locationId || tool.locations !== ToolLocations.MANY)
      return this.holds(tool, ctx, locationId);
    return this.holds(tool, ctx) || readableLocationIds.length > 0;
  }

  private namedLocation(input: unknown): string | undefined {
    if (!input || typeof input !== 'object') return undefined;
    const value = (input as { location_id?: unknown }).location_id;
    return typeof value === 'string' ? value : undefined;
  }

  private translate(error: unknown, tool: string, callId: string): ToolResult {
    if (error instanceof AppException) {
      const text = TOOL_ERROR_MESSAGES[error.errorCode];
      if (text) return toolError(text, error.errorCode);
      this.logger.warn(
        `tool error without a Russian text: ${tool} ${error.errorCode} call=${callId}`,
      );
      return toolError(TOOL_TEXT.failed, error.errorCode);
    }
    if (error instanceof ForbiddenException)
      return toolError(TOOL_TEXT.forbidden, 'FORBIDDEN');
    if (error instanceof NotFoundException)
      return toolError(TOOL_TEXT.notFound, 'NOT_FOUND');
    const code =
      error instanceof HttpException ? `HTTP_${error.getStatus()}` : 'INTERNAL';
    this.logger.error(
      `tool failed: ${tool} call=${callId}`,
      error instanceof Error ? error.stack : String(error),
    );
    return toolError(TOOL_TEXT.failed, code);
  }
}
