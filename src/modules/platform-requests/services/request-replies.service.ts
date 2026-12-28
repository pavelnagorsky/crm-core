import { HttpStatus, Injectable } from '@nestjs/common';
import {
  EmailMessage,
  EmailStatus,
  PlatformRequest,
  PlatformRequestAuthor,
  PlatformRequestChannel,
  PlatformRequestMessage,
  Prisma,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { withTransactionRetry } from '../../../shared/database/transactions/transaction-retry.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { LeadReplyNotification } from '../../notifications/messages/lead-reply.notification.js';
import { RequestReplyNotification } from '../../notifications/messages/request-reply.notification.js';
import { EmailLogService } from '../../notifications/services/email-log.service.js';
import { NotificationsService } from '../../notifications/services/notifications.service.js';
import { UserDirectoryService } from '../../user/directory/services/user-directory.service.js';
import { ReplyDeliveryStatus } from '../enums/reply-delivery-status.enum.js';
import { RequestMessageView } from '../interfaces/request-message-view.interface.js';
import { lockRequest } from '../queries/lock-request.js';
import { stateAfterClient, stateAfterReply } from '../rules/request-state.js';

const NOT_DELIVERED: ReadonlySet<EmailStatus> = new Set([
  EmailStatus.FAILED,
  EmailStatus.SKIPPED,
  EmailStatus.CANCELLED,
]);

/** The conversation after the first message. */
@Injectable()
export class RequestRepliesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly notifications: NotificationsService,
    private readonly emails: EmailLogService,
    private readonly users: UserDirectoryService,
  ) {}

  /** Stores the answer and queues its letter together. A repeat with the same key sends nothing. */
  async reply(
    requestId: string,
    authorId: string,
    text: string,
    idempotencyKey: string,
    now = new Date(),
  ): Promise<void> {
    await withTransactionRetry('platform-request.reply', () =>
      this.db.$transaction(async (tx) => {
        const request = await lockRequest(tx, requestId);
        const sent = await tx.platformRequestMessage.findUnique({
          where: { requestId_idempotencyKey: { requestId, idempotencyKey } },
        });
        if (sent) return;
        const letter = await this.notifications.enqueue(
          this.letter(request, text),
          tx,
        );
        await tx.platformRequestMessage.create({
          data: {
            requestId,
            author: PlatformRequestAuthor.ADMIN,
            authorId,
            text,
            idempotencyKey,
            emailMessageId: letter.id,
            createdAt: now,
          },
        });
        await tx.platformRequest.update({
          where: { id: requestId },
          data: stateAfterReply(),
        });
      }),
    );
  }

  /** What the client answered by mail or by phone, written down by hand. */
  async addClientMessage(
    requestId: string,
    authorId: string,
    text: string,
    now = new Date(),
  ): Promise<void> {
    await withTransactionRetry('platform-request.client-message', () =>
      this.db.$transaction(async (tx) => {
        const request = await lockRequest(tx, requestId);
        this.assertNotTelegram(request);
        await tx.platformRequestMessage.create({
          data: {
            requestId,
            author: PlatformRequestAuthor.CLIENT,
            authorId,
            text,
            createdAt: now,
          },
        });
        await tx.platformRequest.update({
          where: { id: requestId },
          data: stateAfterClient(request, now),
        });
      }),
    );
  }

  /** The messages with what became of their letters; a final outcome is kept: the email log is cleaned up. */
  async views(
    messages: PlatformRequestMessage[],
  ): Promise<RequestMessageView[]> {
    const open = messages.filter(
      ({ emailMessageId, deliveredAt }) => emailMessageId && !deliveredAt,
    );
    const [letters, authors] = await Promise.all([
      open.length
        ? this.emails.findMany(open.map((message) => message.emailMessageId!))
        : [],
      this.users.contacts(messages.flatMap(({ authorId }) => authorId ?? [])),
    ]);
    const letterById = new Map(letters.map((letter) => [letter.id, letter]));
    const names = new Map(authors.map(({ id, name }) => [id, name]));
    return Promise.all(
      messages.map(async (stored) => {
        const letter = letterById.get(stored.emailMessageId ?? '');
        const message = letter
          ? await this.keepOutcome(stored, letter)
          : stored;
        return {
          message,
          writtenBy: names.get(message.authorId ?? '') ?? null,
          delivery: deliveryOf(message, letter),
        };
      }),
    );
  }

  private async keepOutcome(
    message: PlatformRequestMessage,
    letter: EmailMessage,
  ): Promise<PlatformRequestMessage> {
    const deliveredAt =
      letter.status === EmailStatus.SENT ? letter.sentAt : null;
    // A failed letter may be sent again from the email log.
    const failedAt = NOT_DELIVERED.has(letter.status)
      ? (letter.failedAt ?? letter.cancelledAt ?? letter.queuedAt)
      : null;
    if (!deliveredAt && failedAt?.getTime() === message.failedAt?.getTime())
      return message;
    const data = {
      deliveredAt,
      failedAt,
    } satisfies Prisma.PlatformRequestMessageUpdateManyMutationInput;
    await this.db.platformRequestMessage.updateMany({
      where: { id: message.id },
      data,
    });
    return { ...message, ...data };
  }

  private letter(request: PlatformRequest, text: string) {
    this.assertNotTelegram(request);
    if (!request.email)
      throw new AppException(
        ErrorCode.PLATFORM_REQUEST_HAS_NO_EMAIL,
        HttpStatus.CONFLICT,
      );
    const reply = { text, message: request.message };
    return request.channel === PlatformRequestChannel.SITE_FORM
      ? new LeadReplyNotification(request.email, reply)
      : new RequestReplyNotification(request.email, reply);
  }

  private assertNotTelegram({ channel }: PlatformRequest): void {
    if (channel === PlatformRequestChannel.TELEGRAM)
      throw new AppException(
        ErrorCode.PLATFORM_REQUEST_LED_BY_TELEGRAM,
        HttpStatus.CONFLICT,
      );
  }
}

function deliveryOf(
  message: PlatformRequestMessage,
  letter: EmailMessage | undefined,
): ReplyDeliveryStatus | null {
  if (message.deliveredAt) return ReplyDeliveryStatus.SENT;
  if (message.failedAt) return ReplyDeliveryStatus.FAILED;
  return letter ? ReplyDeliveryStatus.SENDING : null;
}
