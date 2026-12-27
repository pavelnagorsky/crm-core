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
import { EmailTemplate } from '../../notifications/enums/email-template.enum.js';
import { EmailLogService } from '../../notifications/services/email-log.service.js';
import { PlatformNotesFacade } from '../../platform-notes/services/platform-notes.facade.js';
import { URGENT_REASONS } from '../constants/attention.constants.js';
import { AttentionReport } from '../interfaces/attention-report.interface.js';
import { buildAttention } from '../rules/build-attention.js';
import { AttentionSignalsService } from './attention-signals.service.js';

const ACCESS_END_EMAILS = [
  EmailTemplate.SUBSCRIPTION_TRIAL_ENDING,
  EmailTemplate.SUBSCRIPTION_PERIOD_ENDING,
  EmailTemplate.SUBSCRIPTION_ACCESS_LIMITED,
  EmailTemplate.SUBSCRIPTION_ACCESS_ENDED,
];

/** «Требует внимания»: whom to call today and whom to keep an eye on. */
@Injectable()
export class AttentionService {
  constructor(
    private readonly db: DatabaseService,
    private readonly signals: AttentionSignalsService,
    private readonly notes: PlatformNotesFacade,
    private readonly emails: EmailLogService,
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
      this.emails.lastSentByBrand(brandIds, ACCESS_END_EMAILS),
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
    subjectId: string,
    reason: PlatformAttentionReason,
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
    const signal = signals
      .filter((item) => item.subjectId === subjectId && item.reason === reason)
      .sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime())[0];
    if (!signal) throw new NotFoundException('There is no such reason now');
    const last =
      reason === PlatformAttentionReason.ACCESS_ENDING && signal.dueAt < until
        ? signal.dueAt
        : until;
    const data = { marker: signal.marker, until: last };
    await this.db.platformSnooze.upsert({
      where: { subjectId_reason: { subjectId, reason } },
      create: { subjectId, reason, ...data },
      update: data,
    });
    return last;
  }

  async wake(
    subjectId: string,
    reason: PlatformAttentionReason,
  ): Promise<void> {
    await this.db.platformSnooze.deleteMany({ where: { subjectId, reason } });
  }
}
