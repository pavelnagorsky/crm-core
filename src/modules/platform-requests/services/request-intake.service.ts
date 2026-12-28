import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  PlatformRequest,
  PlatformRequestChannel,
  PlatformRequestKind,
  Prisma,
  User,
} from '@prisma/client';
import { IFrontendConfig } from '../../../config/interfaces/frontend-config.interface.js';
import { IMailerConfig } from '../../../config/interfaces/mailer-config.interface.js';
import { DatabaseService } from '../../../database/database.service.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { PrivateFilesService } from '../../files/services/private-files.service.js';
import { FeedbackEmailData } from '../../notifications/interfaces/feedback-email-data.interface.js';
import { SupportRequestEmailData } from '../../notifications/interfaces/support-request-email-data.interface.js';
import { FeedbackForwardedNotification } from '../../notifications/messages/feedback-forwarded.notification.js';
import { FeedbackReceivedNotification } from '../../notifications/messages/feedback-received.notification.js';
import { SupportRequestForwardedNotification } from '../../notifications/messages/support-request-forwarded.notification.js';
import { SupportRequestReceivedNotification } from '../../notifications/messages/support-request-received.notification.js';
import { NotificationsService } from '../../notifications/services/notifications.service.js';
import { UserService } from '../../user/services/user.service.js';
import { CreateFeedbackDto } from '../dto/create-feedback.dto.js';
import { CreateSupportRequestDto } from '../dto/create-support-request.dto.js';
import { RequestPersonService } from './request-person.service.js';

/**
 * Takes requests from the site and the CRM. The letters to the author and to the mailbox of Klendo are queued in the
 * transaction that stores the request: both are saved or neither.
 */
@Injectable()
export class RequestIntakeService {
  private readonly mailboxes: IMailerConfig;
  private readonly domain: string;

  constructor(
    private readonly db: DatabaseService,
    private readonly privateFiles: PrivateFilesService,
    private readonly users: UserService,
    private readonly people: RequestPersonService,
    private readonly notifications: NotificationsService,
    config: ConfigService,
  ) {
    this.mailboxes = config.get<IMailerConfig>('emailConfig')!;
    this.domain = config.get<IFrontendConfig>('frontend')!.domain;
  }

  /** «Задать вопрос»; `userId` is null for guests. Attachments are linked in the given order. */
  async createQuestion(
    dto: CreateSupportRequestDto,
    userId: string | null,
    now = new Date(),
  ): Promise<string> {
    const fileIds = dto.fileIds ?? [];
    if (!userId && fileIds.length)
      throw new AppException(
        ErrorCode.SUPPORT_ATTACHMENTS_REQUIRE_AUTH,
        HttpStatus.BAD_REQUEST,
      );
    const user = userId ? await this.users.findById(userId) : null;
    const email = replyEmail(dto.email, user);
    const author = userId
      ? await this.people.byUser(userId)
      : await this.people.byConfirmedContact({ email, phone: null });
    return this.db.$transaction(async (tx) => {
      const request = await tx.platformRequest.create({
        data: {
          channel: PlatformRequestChannel.QUESTION,
          ...author,
          email,
          message: dto.message,
          createdAt: now,
          waitingSince: now,
        },
      });
      if (userId && fileIds.length) {
        await this.privateFiles.attach(fileIds, userId, tx);
        await tx.platformRequestAttachment.createMany({
          data: fileIds.map((privateFileId, position) => ({
            requestId: request.id,
            privateFileId,
            position,
          })),
        });
      }
      await this.notifyQuestion(
        {
          requestId: request.id,
          email,
          userName: accountName(user),
          message: dto.message,
          attachmentCount: fileIds.length,
          adminLink: this.adminLink(request),
        },
        tx,
      );
      return request.id;
    });
  }

  /** A form of the marketing site: a demo or a move from another service. */
  async createSiteRequest(
    dto: CreateFeedbackDto,
    now = new Date(),
  ): Promise<string> {
    const contacts = { phone: dto.phone || null, email: dto.email || null };
    if (!contacts.phone && !contacts.email)
      throw new AppException(
        ErrorCode.PLATFORM_REQUEST_CONTACT_REQUIRED,
        HttpStatus.BAD_REQUEST,
      );
    const author = await this.people.byConfirmedContact(contacts);
    return this.db.$transaction(async (tx) => {
      const request = await tx.platformRequest.create({
        data: {
          channel: PlatformRequestChannel.SITE_FORM,
          kind: dto.kind ?? PlatformRequestKind.DEMO,
          ...author,
          ...contacts,
          name: dto.name,
          company: dto.company || null,
          message: dto.message || null,
          createdAt: now,
          waitingSince: now,
        },
      });
      await this.notifySiteRequest(
        {
          requestId: request.id,
          variant: request.kind!,
          name: dto.name,
          company: request.company,
          phone: request.phone,
          email: request.email,
          message: request.message,
          adminLink: this.adminLink(request),
        },
        tx,
      );
      return request.id;
    });
  }

  private async notifyQuestion(
    data: SupportRequestEmailData,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    await this.notifications.enqueue(
      new SupportRequestReceivedNotification(data),
      tx,
    );
    await this.notifications.enqueue(
      new SupportRequestForwardedNotification(
        this.mailboxes.supportEmail,
        data,
      ),
      tx,
    );
  }

  private async notifySiteRequest(
    data: FeedbackEmailData,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    if (data.email)
      await this.notifications.enqueue(
        new FeedbackReceivedNotification(data.email, data),
        tx,
      );
    await this.notifications.enqueue(
      new FeedbackForwardedNotification(this.mailboxes.salesEmail, data),
      tx,
    );
  }

  private adminLink({ id }: PlatformRequest): string {
    return new URL(`/admin/requests/${id}/`, this.domain).toString();
  }
}

function replyEmail(provided: string | null | undefined, user: User | null) {
  const email = provided || user?.email?.trim().toLowerCase();
  if (!email)
    throw new AppException(
      ErrorCode.SUPPORT_EMAIL_REQUIRED,
      HttpStatus.BAD_REQUEST,
    );
  return email;
}

function accountName(user: User | null): string | null {
  if (!user) return null;
  return (
    [user.firstName, user.lastName].filter(Boolean).join(' ') ||
    user.email ||
    user.phone
  );
}
