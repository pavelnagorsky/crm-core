import { Injectable } from '@nestjs/common';
import {
  Prisma,
  SmsMessage,
  SmsMessageKind,
  SmsMessageStatus,
  SmsProviderKind,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import {
  isPhoneSearchable,
  phoneSearchPatterns,
} from '../../../shared/phone/phone-search-patterns.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { SMS_ERROR_UNAVAILABLE } from '../constants/sms-queue.constants.js';
import { SmsMessageSearchRequestDto } from '../dto/sms-message-search-request.dto.js';
import { NewSmsMessage } from '../interfaces/new-sms-message.interface.js';
import { SmsSearchResult } from '../interfaces/sms-search-result.interface.js';
import { smsLength } from '../rules/sms-length.rules.js';
import { SmsStatusEntry } from '../interfaces/sms-status-entry.interface.js';
import { SMS_MAILING_KINDS } from '../constants/sms-default-texts.js';

/** SMS ids read at once. */
const STATUS_CHUNK = 5000;

type Db = Prisma.TransactionClient;

const PROBLEM_STATUSES: SmsMessageStatus[] = [
  SmsMessageStatus.FAILED,
  SmsMessageStatus.NOT_DELIVERED,
  SmsMessageStatus.UNKNOWN,
];

/** Owns SmsMessage: the queue and the log of client SMS. */
@Injectable()
export class SmsMessageService {
  constructor(private readonly db: DatabaseService) {}

  transaction<T>(work: (tx: Db) => Promise<T>): Promise<T> {
    return this.db.$transaction(work);
  }

  create(message: NewSmsMessage, tx: Db = this.db): Promise<SmsMessage> {
    return tx.smsMessage.create({
      data: {
        ...message,
        segments: smsLength(message.text).segments,
        status: SmsMessageStatus.QUEUED,
      },
    });
  }

  find(id: string): Promise<SmsMessage | null> {
    return this.db.smsMessage.findUnique({ where: { id } });
  }

  findWithBooking(
    id: string,
  ): Promise<(SmsMessage & { booking: { startAt: Date } | null }) | null> {
    return this.db.smsMessage.findUnique({
      where: { id },
      include: { booking: { select: { startAt: true } } },
    });
  }

  /**
   * Event SMS of the booking still waiting (a night message): a newer state replaces them.
   * The rows are deleted; their jobs find nothing and do nothing. A waiting review request
   * stays: the delivery checks it on its own.
   */
  async deleteWaitingEvents(bookingId: string, tx: Db): Promise<number> {
    const { count } = await tx.smsMessage.deleteMany({
      where: {
        bookingId,
        status: SmsMessageStatus.QUEUED,
        attempts: 0,
        kind: {
          notIn: [
            SmsMessageKind.REMINDER,
            SmsMessageKind.REVIEW_REQUEST,
            SmsMessageKind.TEST,
          ],
        },
      },
    });
    return count;
  }

  /** The newest message of this kind of the booking. */
  latestOfKind(
    bookingId: string,
    kind: SmsMessageKind,
  ): Promise<SmsMessage | null> {
    return this.db.smsMessage.findFirst({
      where: { bookingId, kind },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }

  /** A queued message no longer needed: deleted, the log never shows it. */
  async discard(id: string): Promise<void> {
    await this.db.smsMessage.deleteMany({
      where: { id, status: SmsMessageStatus.QUEUED },
    });
  }

  /** Reminder keys already used by these bookings. */
  async reminderKeys(
    bookingIds: string[],
    db: Prisma.TransactionClient = this.db,
  ): Promise<Set<string>> {
    if (!bookingIds.length) return new Set();
    const rows = await db.smsMessage.findMany({
      where: {
        bookingId: { in: bookingIds },
        kind: SmsMessageKind.REMINDER,
        reminderKey: { not: null },
      },
      select: { bookingId: true, reminderKey: true },
    });
    return new Set(rows.map((row) => `${row.bookingId}|${row.reminderKey}`));
  }

  /**
   * Takes the message for an attempt: only one worker gets it, and an attempt interrupted
   * before its result was written stays visible as `attempts` without an error.
   */
  async startAttempt(
    message: SmsMessage,
    provider: SmsProviderKind,
    sender: string,
  ): Promise<boolean> {
    const { count } = await this.db.smsMessage.updateMany({
      where: {
        id: message.id,
        status: SmsMessageStatus.QUEUED,
        attempts: message.attempts,
      },
      data: {
        attempts: message.attempts + 1,
        errorCode: null,
        provider,
        sender,
      },
    });
    return count === 1;
  }

  async markSent(id: string, providerMessageId: string | null): Promise<void> {
    await this.db.smsMessage.updateMany({
      where: { id, status: SmsMessageStatus.QUEUED },
      data: {
        status: SmsMessageStatus.SENT,
        providerMessageId,
        sentAt: new Date(),
        errorCode: null,
      },
    });
  }

  /** FAILED or UNKNOWN: the message is done. False when the message was not waiting any more. */
  async finish(
    id: string,
    status: SmsMessageStatus,
    errorCode: string | null,
    tx: Db = this.db,
  ): Promise<boolean> {
    const { count } = await tx.smsMessage.updateMany({
      where: { id, status: SmsMessageStatus.QUEUED },
      data: { status, errorCode, finishedAt: new Date() },
    });
    return count === 1;
  }

  /** A network failure before the service took it: stays QUEUED for the next attempt. */
  async markRetrying(id: string): Promise<void> {
    await this.db.smsMessage.updateMany({
      where: { id, status: SmsMessageStatus.QUEUED },
      data: { errorCode: SMS_ERROR_UNAVAILABLE },
    });
  }

  async deleteCreatedBefore(before: Date): Promise<number> {
    const { count } = await this.db.smsMessage.deleteMany({
      where: { createdAt: { lt: before } },
    });
    return count;
  }

  countTests(locationId: string, since: Date): Promise<number> {
    return this.db.smsMessage.count({
      where: {
        locationId,
        kind: SmsMessageKind.TEST,
        createdAt: { gte: since },
      },
    });
  }

  /** Mailing tests sent from these locations since then (docs/mailings-api.md, section 3.8). */
  countMailingTests(
    locationIds: readonly string[],
    since: Date,
  ): Promise<number> {
    if (!locationIds.length) return Promise.resolve(0);
    return this.db.smsMessage.count({
      where: {
        locationId: { in: [...locationIds] },
        kind: SmsMessageKind.MAILING_TEST,
        createdAt: { gte: since },
      },
    });
  }

  /** Status and error of each SMS by id; deleted ones are absent. */
  async statuses(ids: readonly string[]): Promise<Map<string, SmsStatusEntry>> {
    const result = new Map<string, SmsStatusEntry>();
    for (let start = 0; start < ids.length; start += STATUS_CHUNK) {
      const rows = await this.db.smsMessage.findMany({
        where: { id: { in: ids.slice(start, start + STATUS_CHUNK) } },
        select: { id: true, status: true, errorCode: true },
      });
      for (const row of rows)
        result.set(row.id, { status: row.status, errorCode: row.errorCode });
    }
    return result;
  }

  /** Ids of the mailing SMS (not tests) of the locations in these statuses, sent in the range. */
  async mailingIdsWithStatus(
    locationIds: readonly string[],
    statuses: readonly SmsMessageStatus[],
    range: { from: Date | null; to: Date | null },
  ): Promise<string[]> {
    if (!locationIds.length || !statuses.length) return [];
    const rows = await this.db.smsMessage.findMany({
      where: {
        locationId: { in: [...locationIds] },
        kind: {
          in: [...SMS_MAILING_KINDS].filter(
            (kind) => kind !== SmsMessageKind.MAILING_TEST,
          ),
        },
        status: { in: [...statuses] },
        sendAt: {
          ...(range.from ? { gte: range.from } : {}),
          ...(range.to ? { lt: range.to } : {}),
        },
      },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  /** Locations with sent messages still waiting for a final status. */
  async locationsAwaitingStatus(sentSince: Date): Promise<string[]> {
    const rows = await this.db.smsMessage.groupBy({
      by: ['locationId'],
      where: {
        status: SmsMessageStatus.SENT,
        providerMessageId: { not: null },
        sentAt: { gte: sentSince },
      },
    });
    return rows.map((row) => row.locationId);
  }

  awaitingStatus(
    locationId: string,
    provider: SmsProviderKind,
    sentSince: Date,
    take: number,
  ): Promise<SmsMessage[]> {
    return this.db.smsMessage.findMany({
      where: {
        locationId,
        provider,
        status: SmsMessageStatus.SENT,
        providerMessageId: { not: null },
        sentAt: { gte: sentSince },
      },
      orderBy: { sentAt: 'asc' },
      take,
    });
  }

  /** DELIVERED or NOT_DELIVERED; false when the message already had a final status. */
  async markFinal(
    id: string,
    status: SmsMessageStatus,
    finishedAt: Date,
    tx: Db = this.db,
  ): Promise<boolean> {
    const { count } = await tx.smsMessage.updateMany({
      where: { id, status: SmsMessageStatus.SENT },
      data: { status, finishedAt },
    });
    return count === 1;
  }

  /** The last messages of each booking, newest first. */
  async recentByBookings(
    bookingIds: string[],
    perBooking: number,
  ): Promise<Map<string, SmsMessage[]>> {
    const result = new Map<string, SmsMessage[]>();
    if (!bookingIds.length) return result;
    const rows = await this.db.smsMessage.findMany({
      where: { bookingId: { in: [...new Set(bookingIds)] } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    for (const row of rows) {
      const list = result.get(row.bookingId!) ?? [];
      if (list.length < perBooking) list.push(row);
      result.set(row.bookingId!, list);
    }
    return result;
  }

  isProblem(message: SmsMessage | undefined): boolean {
    return !!message && PROBLEM_STATUSES.includes(message.status);
  }

  async search(
    locationId: string,
    timezone: string,
    dto: SmsMessageSearchRequestDto,
  ): Promise<SmsSearchResult> {
    const where: Prisma.SmsMessageWhereInput = {
      locationId,
      createdAt: TimeUtils.zonedDaysRange(dto.from, dto.to, timezone),
      ...(dto.kind ? { kind: dto.kind } : {}),
      ...(dto.status ? { status: dto.status } : {}),
      ...searchWhere(dto.search),
    };
    const [items, totalItems] = await Promise.all([
      this.db.smsMessage.findMany({
        where,
        include: { booking: { select: { startAt: true } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (dto.page - 1) * dto.pageSize,
        take: dto.pageSize,
      }),
      this.db.smsMessage.count({ where }),
    ]);
    return { items, totalItems };
  }
}

function searchWhere(search: string | undefined): Prisma.SmsMessageWhereInput {
  const text = search?.trim();
  if (!text) return {};
  const digits = text.replace(/\D/g, '');
  return {
    OR: [
      { clientName: { contains: text, mode: 'insensitive' } },
      ...(isPhoneSearchable(digits)
        ? [{ phone: { contains: phoneSearchPatterns(digits).significant } }]
        : []),
    ],
  };
}
