import { Inject, Injectable } from '@nestjs/common';
import { AiConnectionKind } from '@prisma/client';
import type { SlidingWindowStore } from '../../../shared/rate-limit/interfaces/sliding-window-store.interface.js';
import { SLIDING_WINDOW_STORE } from '../../../shared/rate-limit/sliding-window-store.token.js';
import { TOOL_LIMITS } from '../constants/tool-limits.js';
import { TOOL_TEXT } from '../constants/tool-error-messages.js';
import { AssistantTool } from '../interfaces/assistant-tool.interface.js';
import { ToolContext } from '../interfaces/tool-context.interface.js';

/** Limits per connection, not per IP: ChatGPT and Claude call from shared addresses. */
@Injectable()
export class ToolRateLimiter {
  constructor(
    @Inject(SLIDING_WINDOW_STORE) private readonly store: SlidingWindowStore,
  ) {}

  /** Null when the call may go on, otherwise the refusal text. */
  async refusal(tool: AssistantTool, ctx: ToolContext): Promise<string | null> {
    if (ctx.kind === AiConnectionKind.PLATFORM) {
      const { limit, windowMs } = TOOL_LIMITS.platformPerHour;
      const ok = await this.store.tryAcquire(
        `ai-tool:hour:${ctx.connectionId}`,
        limit,
        windowMs,
      );
      return ok ? null : TOOL_TEXT.perHour(limit);
    }
    const { limit, windowMs } = TOOL_LIMITS.salonPerMinute;
    const ok = await this.store.tryAcquire(
      `ai-tool:minute:${ctx.connectionId}`,
      limit,
      windowMs,
    );
    if (!ok) return TOOL_TEXT.perMinute(limit);
    if (tool.dailyLimit) {
      const daily = await this.store.tryAcquire(
        `ai-tool:day:${tool.name}:${ctx.connectionId}`,
        tool.dailyLimit,
        TOOL_LIMITS.dayWindowMs,
      );
      if (!daily) return TOOL_TEXT.perDay(tool.dailyLimit);
    }
    return null;
  }
}
