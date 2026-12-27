import { BadRequestException, HttpStatus, Injectable } from '@nestjs/common';
import {
  PlatformRequest,
  PlatformRequestAuthor,
  PlatformRequestChannel,
  PlatformRequestEventKind,
  PlatformRequestStatus,
  Prisma,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { PrismaErrorCode } from '../../../shared/database/errors/prisma-error-codes.js';
import { withTransactionRetry } from '../../../shared/database/transactions/transaction-retry.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { PrivateFilesService } from '../../files/services/private-files.service.js';
import { lockRequest } from '../queries/lock-request.js';
import { requestNotFound } from '../errors/request-not-found.js';
import { RequestChanges } from '../interfaces/request-changes.interface.js';
import { RequestContactQuery } from '../interfaces/request-contact-query.interface.js';
import { RequestContact } from '../interfaces/request-contact.interface.js';
import { stateByStatus } from '../rules/request-state.js';
import { RequestPersonService } from './request-person.service.js';

/** What the administrator does with a request. */
@Injectable()
export class PlatformRequestsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly privateFiles: PrivateFilesService,
    private readonly people: RequestPersonService,
  ) {}

  async update(
    id: string,
    changes: RequestChanges,
    now = new Date(),
  ): Promise<void> {
    if (Object.values(changes).every((value) => value === undefined))
      throw new BadRequestException('Nothing to change');
    const found = await this.find(id);
    if (changes.status && found.channel === PlatformRequestChannel.TELEGRAM)
      throw new AppException(
        ErrorCode.PLATFORM_REQUEST_LED_BY_TELEGRAM,
        HttpStatus.CONFLICT,
      );
    const brandId = await this.brandOf(found, changes);
    try {
      await withTransactionRetry('platform-request.update', () =>
        this.db.$transaction(async (tx) => {
          const current = await lockRequest(tx, id);
          await tx.platformRequest.update({
            where: { id },
            data: {
              ...(changes.status && changes.status !== current.status
                ? stateByStatus(changes.status, current, now)
                : {}),
              userId: changes.userId,
              brandId,
              ...(changes.dismissUserId &&
              !current.dismissedUserIds.includes(changes.dismissUserId)
                ? { dismissedUserIds: { push: changes.dismissUserId } }
                : {}),
            },
          });
        }),
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === PrismaErrorCode.FOREIGN_KEY_VIOLATION
      )
        throw new AppException(
          ErrorCode.PLATFORM_REQUEST_LINK_NOT_FOUND,
          HttpStatus.NOT_FOUND,
        );
      throw error;
    }
  }

  /** The files go with the request, from the database and from the storage. */
  async remove(id: string): Promise<void> {
    const attachments = await this.db.platformRequestAttachment.findMany({
      where: { requestId: id },
      select: { privateFileId: true },
    });
    const { count } = await this.db.platformRequest.deleteMany({
      where: { id },
    });
    if (!count) throw requestNotFound();
    await this.privateFiles.deleteMany(
      attachments.map(({ privateFileId }) => privateFileId),
    );
  }

  /** Requests that wait for our answer, the longest wait first. */
  waiting(take: number, brandId?: string): Promise<PlatformRequest[]> {
    return this.db.platformRequest.findMany({
      where: {
        brandId,
        waitingSince: { not: null },
        status: {
          in: [PlatformRequestStatus.NEW, PlatformRequestStatus.IN_PROGRESS],
        },
      },
      orderBy: [{ waitingSince: 'asc' }, { id: 'asc' }],
      take,
    });
  }

  findMany(ids: string[]): Promise<PlatformRequest[]> {
    if (!ids.length) return Promise.resolve([]);
    return this.db.platformRequest.findMany({
      where: { id: { in: [...new Set(ids)] } },
    });
  }

  /** Requests of these businesses and people, or these ones, with our last answer in each. */
  async contacts(ids: RequestContactQuery): Promise<RequestContact[]> {
    const requests = await this.db.platformRequest.findMany({
      where: {
        OR: [
          { brandId: { in: ids.brandIds } },
          { userId: { in: ids.userIds } },
          { id: { in: ids.requestIds } },
        ],
      },
      select: {
        id: true,
        userId: true,
        brandId: true,
        messages: {
          where: { author: PlatformRequestAuthor.ADMIN },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { createdAt: true },
        },
        events: {
          where: { kind: PlatformRequestEventKind.ANSWERED },
          orderBy: { at: 'desc' },
          take: 1,
          select: { at: true },
        },
      },
    });
    return requests.map(({ messages, events, ...request }) => ({
      ...request,
      // A talk in Telegram has only events, the others only messages.
      answeredAt: messages.at(0)?.createdAt ?? events.at(0)?.at ?? null,
    }));
  }

  countNew(): Promise<number> {
    return this.db.platformRequest.count({
      where: { status: PlatformRequestStatus.NEW },
    });
  }

  /** Another person brings their only business along; the business of the former one goes with them. */
  private async brandOf(
    request: PlatformRequest,
    { userId, brandId }: RequestChanges,
  ): Promise<string | null | undefined> {
    if (brandId !== undefined) return brandId;
    if (userId === undefined || userId === request.userId) return undefined;
    return userId ? this.people.onlyBusinessOf(userId) : null;
  }

  private async find(id: string): Promise<PlatformRequest> {
    const request = await this.db.platformRequest.findUnique({ where: { id } });
    if (!request) throw requestNotFound();
    return request;
  }
}
