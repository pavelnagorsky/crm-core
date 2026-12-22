import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DEFAULT_ADMIN_TIMEZONE } from '../../notifications/constants/email-admin.constants.js';
import { AiPlatformConnectedNotification } from '../../notifications/messages/ai-platform-connected.notification.js';
import { NotificationsService } from '../../notifications/services/notifications.service.js';
import { McpUrls } from './mcp-urls.service.js';

/** The email about every new connection to the whole platform, to the admin it was made on. */
@Injectable()
export class AiConnectionMailService {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly urls: McpUrls,
  ) {}

  /** Queued with the connection: it goes out only if the connection is committed. */
  async platformConnected(
    email: string,
    clientName: string,
    connectedAt: Date,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    await this.notifications.enqueue(
      new AiPlatformConnectedNotification(
        email,
        clientName,
        connectedAt,
        DEFAULT_ADMIN_TIMEZONE,
        this.urls.adminAiAgents(),
      ),
      tx,
    );
  }
}
