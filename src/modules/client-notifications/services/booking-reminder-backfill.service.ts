import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { runsBackgroundWork } from '../../../config/app-role.config.js';
import { IAppConfig } from '../../../config/interfaces/app-config.interface.js';
import { BookingReminderService } from './booking-reminder.service.js';

/**
 * On start the worker gives rows to future bookings that have none (made before reminder rows
 * existed, or in a location whose reminders were switched on while no row was kept). Safe to
 * repeat: a booking is synced under its lock and a row with the right time is left alone.
 */
@Injectable()
export class BookingReminderBackfill implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(BookingReminderBackfill.name);
  private readonly worker: boolean;
  private stopped = false;
  private running: Promise<void> | null = null;

  constructor(
    private readonly reminders: BookingReminderService,
    config: ConfigService,
  ) {
    this.worker = runsBackgroundWork(config.get<IAppConfig>('app')!.role);
  }

  onApplicationBootstrap(): void {
    if (!this.worker) return;
    this.running = this.reminders
      .backfill(new Date(), () => this.stopped)
      .then((count) => {
        if (count) this.logger.log(`sms reminder rows checked: count=${count}`);
      })
      .catch((error: unknown) => {
        this.logger.error(
          'Reminder backfill failed',
          error instanceof Error ? error.stack : String(error),
        );
      });
  }

  /** Stops after the booking in hand and waits, so the database is not closed under a running sync. */
  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    await this.running;
  }
}
