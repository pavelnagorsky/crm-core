import { Injectable, Logger } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service.js';
import { ToolCallRecord } from '../interfaces/tool-call-record.interface.js';

/** Owns `AssistantToolCall`: one row per call, the source of «это сделал ИИ-агент» answers and daily totals. */
@Injectable()
export class ToolCallLogService {
  private readonly logger = new Logger(ToolCallLogService.name);

  constructor(private readonly db: DatabaseService) {}

  /** Never fails the call: a lost log row is logged, the answer still goes out. */
  async record(row: ToolCallRecord): Promise<void> {
    try {
      await this.db.assistantToolCall.create({
        data: {
          connectionId: row.connectionId,
          userId: row.userId,
          brandId: row.brandId ?? null,
          clientName: row.clientName.slice(0, 200),
          tool: row.tool.slice(0, 64),
          ok: row.ok,
          errorCode: row.errorCode?.slice(0, 64) ?? null,
          targetId: row.targetId ?? null,
          details: row.details?.slice(0, 500) ?? null,
          durationMs: row.durationMs,
        },
      });
    } catch (error) {
      this.logger.warn(
        `tool call log write failed: ${row.tool} ${row.connectionId ?? row.userId} ${String(error)}`,
      );
    }
  }
}
