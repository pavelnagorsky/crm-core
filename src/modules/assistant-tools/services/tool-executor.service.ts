import {
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { AiAccessLevel, UserRole } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { hasRequiredPermissions } from '../../access/utils/has-required-permissions.js';
import { LocationService } from '../../location/services/location.service.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ASSISTANT_TOOLS } from '../constants/assistant-tools.token.js';
import {
  INTERNAL_ERROR,
  RATE_LIMITED,
  TOOL_ERROR_MESSAGES,
  TOOL_TEXT,
} from '../constants/tool-error-messages.js';
import { ToolAudience } from '../enums/tool-audience.enum.js';
import { ToolKind } from '../enums/tool-kind.enum.js';
import { ToolLocations } from '../enums/tool-locations.enum.js';
import { AssistantTool } from '../interfaces/assistant-tool.interface.js';
import { ToolPreview } from '../interfaces/tool-preview.interface.js';
import { ToolContext } from '../interfaces/tool-context.interface.js';
import { ToolRunContext } from '../interfaces/tool-run-context.interface.js';
import { ToolResult } from '../interfaces/tool-result.interface.js';
import {
  locationNotConnected,
  locationRequired,
  toolError,
  toolRefusal,
} from '../utils/tool-result.js';
import { ToolCallLogService } from './tool-call-log.service.js';
import { ToolRateLimiter } from './tool-rate-limiter.service.js';

interface Admitted {
  input: unknown;
  locationId: string | undefined;
  readableLocationIds: string[];
}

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
      userId: ctx.user.sub,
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

  /**
   * What an action would do, checked as the call itself but without its limits and the log: nothing is done. `input` is
   * the full input for `execute` later: with the location and what the person was shown.
   */
  async preview(
    name: string,
    rawInput: unknown,
    ctx: ToolContext,
  ): Promise<
    | { preview: ToolPreview; input: Record<string, unknown> }
    | { refusal: ToolResult }
  > {
    const tool = this.tools.get(name);
    if (!tool?.preview || !this.isVisible(tool, ctx))
      return { refusal: toolError(TOOL_TEXT.unknownTool, 'UNKNOWN_TOOL') };
    const admitted = this.admit(tool, rawInput ?? {}, ctx);
    if ('refusal' in admitted) return admitted;
    const { input, locationId } = admitted;
    try {
      const result = await tool.preview(
        input,
        await this.runContext(admitted, ctx),
      );
      if ('refusal' in result) return result;
      return {
        preview: result.preview,
        input: {
          ...(input as Record<string, unknown>),
          ...result.pinned,
          ...(locationId && { location_id: locationId }),
        },
      };
    } catch (error) {
      return { refusal: this.translate(error, tool.name, randomUUID()) };
    }
  }

  private isVisible(tool: AssistantTool, ctx: ToolContext): boolean {
    if (tool.kind === ToolKind.WRITE && ctx.level !== AiAccessLevel.WRITE)
      return false;
    if (!ctx.audiences.includes(tool.audience)) return false;
    return (
      tool.audience !== ToolAudience.PLATFORM ||
      ctx.user.role === UserRole.ADMIN
    );
  }

  private async run(
    tool: AssistantTool,
    rawInput: unknown,
    ctx: ToolContext,
  ): Promise<ToolResult> {
    const admitted = this.admit(tool, rawInput, ctx);
    if ('refusal' in admitted) return admitted.refusal;

    const limit = await this.limiter.refusal(tool, ctx);
    if (limit) return toolRefusal(limit, RATE_LIMITED);

    const callId = randomUUID();
    try {
      return await tool.run(
        admitted.input,
        await this.runContext(admitted, ctx),
      );
    } catch (error) {
      return this.translate(error, tool.name, callId);
    }
  }

  private async runContext(
    { locationId, readableLocationIds }: Admitted,
    ctx: ToolContext,
  ): Promise<ToolRunContext> {
    const location = locationId
      ? await this.locations.findById(locationId)
      : undefined;
    return { ...ctx, location, readableLocationIds };
  }

  /** The input is right and the person may do it there. */
  private admit(
    tool: AssistantTool,
    rawInput: unknown,
    ctx: ToolContext,
  ): Admitted | { refusal: ToolResult } {
    const parsed = tool.input.safeParse(rawInput, { error: RU_ERRORS });
    if (!parsed.success) {
      const lines = parsed.error.issues.map(
        (issue) => `${issue.path.join('.') || 'вход'}: ${issue.message}`,
      );
      return {
        refusal: toolError(
          `${TOOL_TEXT.invalidInput}. ${lines.join('; ')}.`,
          'INVALID_INPUT',
        ),
      };
    }
    const input = parsed.data;

    const named = this.namedLocation(input);
    if (named && !ctx.locationIds.includes(named))
      return {
        refusal: locationNotConnected(),
      };
    const many = tool.locations === ToolLocations.MANY;
    const locationId =
      named ??
      (!many && ctx.locationIds.length === 1 ? ctx.locationIds[0] : undefined);

    const readableLocationIds = this.readableLocations(tool, ctx, locationId);
    if (!this.allowed(tool, ctx, locationId, readableLocationIds))
      return {
        refusal:
          !locationId && !many && ctx.locationIds.length > 1
            ? locationRequired()
            : toolRefusal(TOOL_TEXT.forbidden, 'FORBIDDEN'),
      };
    return { input, locationId, readableLocationIds };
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
      const message = TOOL_ERROR_MESSAGES[error.errorCode];
      if (typeof message === 'string')
        return toolError(message, error.errorCode);
      if (message)
        return toolRefusal(message.text, error.errorCode, message.advice);
      this.logger.warn(
        `tool error without a Russian text: ${tool} ${error.errorCode} call=${callId}`,
      );
      return toolRefusal(TOOL_TEXT.failed, error.errorCode);
    }
    if (error instanceof ForbiddenException)
      return toolRefusal(TOOL_TEXT.forbidden, 'FORBIDDEN');
    if (error instanceof NotFoundException)
      return toolError(TOOL_TEXT.notFound, 'NOT_FOUND');
    const code =
      error instanceof HttpException
        ? `HTTP_${error.getStatus()}`
        : INTERNAL_ERROR;
    this.logger.error(
      `tool failed: ${tool} call=${callId}`,
      error instanceof Error ? error.stack : String(error),
    );
    return toolRefusal(TOOL_TEXT.failed, code);
  }
}
