import {
  BadRequestException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PlatformAttentionReason } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { BillingDirectoryService } from '../../billing/directory/services/billing-directory.service.js';
import { PlatformNotesFacade } from '../../platform-notes/services/platform-notes.facade.js';
import { URGENT_REASONS } from '../constants/attention.constants.js';
import { AttentionReport } from '../interfaces/attention-report.interface.js';
import { AttentionSignal } from '../interfaces/attention-signal.interface.js';
import { buildAttention } from '../rules/build-attention.js';
import { AttentionSignalsService } from './attention-signals.service.js';

type AttentionKey = Pick<AttentionSignal, 'subjectId' | 'reason' | 'marker'>;

/** Snoozes that ended longer ago are of no use. */
const KEEP_ENDED_DAYS = 30;
const DAY_MS = 86_400_000;

/** «Требует внимания»: whom to call today and whom to keep an eye on. */
@Injectable()
export class AttentionService {
  constructor(
    private readonly db: DatabaseService,
    private readonly signals: AttentionSignalsService,
    private readonly notes: PlatformNotesFacade,
    private readonly billing: BillingDirectoryService,
  ) {}

  async report(brandId?: string, now = new Date()): Promise<AttentionReport> {
    const [{ signals, failed }, snoozes] = await Promise.all([
      this.signals.collect(now, brandId),
      this.db.platformSnooze.findMany({ where: { until: { gt: now } } }),
    ]);
    const board = buildAttention(signals, snoozes, now);
    const shown = [...board.today, ...board.watch];
    const brandIds = shown.flatMap(({ business }) => business?.id ?? []);
    const userIds = shown.flatMap(({ user }) => user?.id ?? []);
    const [brandNotes, userNotes, noticesSentAt] = await Promise.all([
      this.notes.lastByBrands(brandIds),
      this.notes.lastByUsers(userIds),
      this.billing.endNoticesSentAt(brandIds),
    ]);
    return {
      ...board,
      failed,
      lastNotes: new Map([...brandNotes, ...userNotes]),
      noticesSentAt,
    };
  }

  /** Puts one reason off and returns until when: the end of access itself cannot be passed over. */
  async snooze(
    { subjectId, reason, marker }: AttentionKey,
    until: Date,
    now = new Date(),
  ): Promise<Date> {
    if (URGENT_REASONS.has(reason))
      throw new AppException(
        ErrorCode.ATTENTION_CANNOT_BE_SNOOZED,
        HttpStatus.CONFLICT,
      );
    if (until <= now)
      throw new BadRequestException('until must be in the future');
    const { signals } = await this.signals.collect(now);
    const signal = signals.find(
      (item) =>
        item.subjectId === subjectId &&
        item.reason === reason &&
        item.marker === marker,
    );
    if (!signal) throw new NotFoundException('There is no such reason now');
    const last =
      reason === PlatformAttentionReason.ACCESS_ENDING && signal.dueAt < until
        ? signal.dueAt
        : until;
    await this.db.platformSnooze.upsert({
      where: {
        subjectId_reason_marker: { subjectId, reason, marker },
      },
      create: { subjectId, reason, marker, until: last },
      update: { until: last },
    });
    await this.db.platformSnooze.deleteMany({
      where: {
        until: { lt: new Date(now.getTime() - KEEP_ENDED_DAYS * DAY_MS) },
      },
    });
    return last;
  }

  async wake({ subjectId, reason, marker }: AttentionKey): Promise<void> {
    await this.db.platformSnooze.deleteMany({
      where: { subjectId, reason, marker },
    });
  }
}
