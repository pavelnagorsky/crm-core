import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ClientBotStatus, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AdminClientBotSearchRequestDto } from '../dto/admin-client-bot-search-request.dto.js';

@Injectable()
export class AdminClientBots {
  private readonly logger = new Logger(AdminClientBots.name);

  constructor(private readonly db: DatabaseService) {}

  async search({
    search,
    page,
    pageSize,
  }: Pick<AdminClientBotSearchRequestDto, 'search' | 'page' | 'pageSize'>) {
    const contains = search && {
      contains: search,
      mode: 'insensitive' as const,
    };
    const where: Prisma.ClientBotWhereInput = {
      status: { not: ClientBotStatus.REPLACED },
      ...(contains && {
        OR: [{ username: contains }, { brand: { name: contains } }],
      }),
    };
    const [items, totalItems] = await Promise.all([
      this.db.clientBot.findMany({
        where,
        include: { brand: { select: { name: true } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.db.clientBot.count({ where }),
    ]);
    return { items, totalItems };
  }

  /** An administrator of Klendo; the owner sees the reason. Null starts it again. */
  async setStopped(botId: string, reason: string | null): Promise<void> {
    const { count } = await this.db.clientBot.updateMany({
      where: { id: botId, status: { not: ClientBotStatus.REPLACED } },
      data: { stoppedAt: reason ? new Date() : null, stopReason: reason },
    });
    if (!count)
      throw new AppException(
        ErrorCode.CLIENT_BOT_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    this.logger.log(
      `client bot ${reason ? 'stopped' : 'resumed'} by support: botId=${botId}`,
    );
  }
}
