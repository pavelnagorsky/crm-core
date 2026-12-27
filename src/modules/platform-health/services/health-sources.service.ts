import { Injectable, Logger } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service.js';
import { JobQueueService } from '../../../shared/queue/job-queue.service.js';
import { RedisService } from '../../../shared/redis/redis.service.js';
import { AiSettings } from '../../ai-allowance/services/ai-settings.service.js';
import { AiSpendingService } from '../../ai-allowance/services/ai-spending.service.js';
import { AssistantRequestUsageService } from '../../assistant-chat/services/assistant-request-usage.service.js';
import { BookingDirectoryService } from '../../bookings/directory/services/booking-directory.service.js';
import { SmsUsageService } from '../../client-notifications/services/sms-usage.service.js';
import { EmailLogService } from '../../notifications/services/email-log.service.js';
import { PhoneCodeDirectoryService } from '../../phone-verification/directory/services/phone-code-directory.service.js';
import { DAY_MS, GRAFANA_TIMEOUT_MS } from '../constants/health.constants.js';
import { HealthSources } from '../interfaces/health-sources.interface.js';

/** What the services of Klendo know about themselves. A failed source is `undefined`, never a failed page. */
@Injectable()
export class HealthSourcesService {
  private readonly logger = new Logger(HealthSourcesService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly redis: RedisService,
    private readonly jobQueue: JobQueueService,
    private readonly emails: EmailLogService,
    private readonly bookings: BookingDirectoryService,
    private readonly codes: PhoneCodeDirectoryService,
    private readonly salonSms: SmsUsageService,
    private readonly aiSettings: AiSettings,
    private readonly aiSpending: AiSpendingService,
    private readonly assistant: AssistantRequestUsageService,
  ) {}

  async collect(now: Date): Promise<HealthSources> {
    const since = new Date(now.getTime() - DAY_MS);
    const [
      database,
      redis,
      lastBookingAt,
      email,
      codes,
      salonSms,
      aiSpending,
      assistant,
    ] = await Promise.all([
      this.safe('database', () => this.selectOne()),
      this.safe('redis', () => this.redis.ping()),
      this.safe('bookings', () => this.bookings.lastOnlineBookingAt()),
      this.safe('email', () =>
        this.emails.healthSnapshot(since, this.jobQueue.ready, now),
      ),
      this.safe('sms codes', () => this.codes.snapshot(since)),
      this.safe('salon sms', () => this.salonSms.healthSnapshot(since)),
      this.safe('ai spending', () => this.aiSpending.today(now)),
      this.safe('assistant', () => this.assistant.healthSnapshot(since)),
    ]);
    return {
      database: database === true,
      redis,
      lastBookingAt,
      email,
      codes,
      salonSms,
      aiEnabled: this.aiSettings.enabled,
      aiSpending,
      assistant,
    };
  }

  private async selectOne(): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error('timeout')),
        GRAFANA_TIMEOUT_MS,
      );
    });
    try {
      await Promise.race([this.db.$queryRaw`SELECT 1`, timeout]);
      return true;
    } finally {
      clearTimeout(timer);
    }
  }

  private async safe<T>(
    source: string,
    read: () => Promise<T>,
  ): Promise<T | undefined> {
    try {
      return await read();
    } catch (error) {
      this.logger.warn(`Health source failed: ${source}: ${String(error)}`);
      return undefined;
    }
  }
}
