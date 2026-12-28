import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  PlatformRequest,
  PlatformRequestChannel,
  Prisma,
} from '@prisma/client';
import { IMailerConfig } from '../../../config/interfaces/mailer-config.interface.js';
import { DatabaseService } from '../../../database/database.service.js';
import { PrivateFilesService } from '../../files/services/private-files.service.js';
import { PREVIOUS_REQUESTS } from '../constants/platform-requests.constants.js';
import { requestNotFound } from '../errors/request-not-found.js';
import { RequestDetails } from '../interfaces/request-details.interface.js';
import { RequestListService } from './request-list.service.js';
import { RequestPersonService } from './request-person.service.js';
import { RequestRepliesService } from './request-replies.service.js';

/** The card of a request: the conversation, who writes and what they asked before. */
@Injectable()
export class RequestDetailsService {
  private readonly mailboxes: IMailerConfig;

  constructor(
    private readonly db: DatabaseService,
    private readonly list: RequestListService,
    private readonly people: RequestPersonService,
    private readonly replies: RequestRepliesService,
    private readonly privateFiles: PrivateFilesService,
    config: ConfigService,
  ) {
    this.mailboxes = config.get<IMailerConfig>('emailConfig')!;
  }

  /** Links to the files expire: load the card again for new ones. */
  async find(id: string): Promise<RequestDetails> {
    const found = await this.db.platformRequest.findUnique({
      where: { id },
      include: {
        messages: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
        events: { orderBy: [{ at: 'asc' }, { id: 'asc' }] },
        attachments: { orderBy: { position: 'asc' } },
      },
    });
    if (!found) throw requestNotFound();
    const { messages, events, attachments, ...request } = found;
    const [[item], views, files, possibleUser, previous] = await Promise.all([
      this.list.withLinks([request]),
      this.replies.views(messages),
      this.privateFiles.signMany(
        attachments.map(({ privateFileId }) => privateFileId),
      ),
      this.people.guess(request),
      this.previous(request),
    ]);
    return {
      ...item,
      messages: views,
      events,
      files,
      possibleUser,
      previous,
      replyMailbox:
        request.channel === PlatformRequestChannel.SITE_FORM
          ? this.mailboxes.salesEmail
          : this.mailboxes.supportEmail,
    };
  }

  /** Other requests of the same person or from the same contact, the newest first. */
  private async previous(request: PlatformRequest): Promise<PlatformRequest[]> {
    const { id, userId, email, phone, telegramUserId } = request;
    const same: Prisma.PlatformRequestWhereInput[] = [
      ...(userId ? [{ userId }] : []),
      ...(email ? [{ email }] : []),
      ...(phone ? [{ phone }] : []),
      ...(telegramUserId ? [{ telegramUserId }] : []),
    ];
    return this.db.platformRequest.findMany({
      where: { id: { not: id }, OR: same },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: PREVIOUS_REQUESTS,
    });
  }
}
