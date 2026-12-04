import { Injectable, Logger } from '@nestjs/common';
import { SmsConnection } from '@prisma/client';
import { SmsBalance } from '../../../shared/sms/interfaces/sms-balance.interface.js';
import { DomainEventData } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { SmsBalanceLow } from '../events/sms-connection.events.js';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import {
  SMS_LOW_BALANCE_DAYS,
  SMS_USAGE_DAYS,
  creditsDaysLeft,
  smsDaysLeft,
} from '../rules/sms-balance.rules.js';
import { SmsConnectionService } from './sms-connection.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Daily: asks every active connection for its balance, keeps it as the day's snapshot and
 * forecasts how long it lasts. A service that counts messages is compared with the messages sent
 * in the last 30 days; any other by the average daily drop of its snapshots. Below 7 days
 * `SmsBalanceLow` is published once per drop (`lowBalanceNotifiedAt`); 7 days or more clears
 * the mark.
 */
@Injectable()
export class SmsBalanceCron {
  private readonly logger = new Logger(SmsBalanceCron.name);

  constructor(private readonly connections: SmsConnectionService) {}

  @ExclusiveCron('0 0 9 * * *')
  async check(now = new Date()): Promise<number> {
    const active = await this.connections.listActive();
    if (!active.length) return 0;
    const used = await this.connections.sentSegments(
      active.map((connection) => connection.locationId),
      new Date(now.getTime() - SMS_USAGE_DAYS * DAY_MS),
    );
    let notified = 0;
    for (const connection of active) {
      try {
        const balance = await this.connections.balanceOf(connection);
        if (!balance) continue;
        if (balance.credits !== null)
          await this.connections.saveSnapshot(
            connection.id,
            balance.credits,
            now,
          );
        const forecast = await this.forecast(
          connection,
          balance,
          used.get(connection.locationId) ?? 0,
          now,
        );
        if (!forecast) continue;
        const { daysLeft, data } = forecast;
        if (daysLeft >= SMS_LOW_BALANCE_DAYS) {
          if (connection.lowBalanceNotifiedAt)
            await this.connections.balanceRestored(connection.id);
          continue;
        }
        if (connection.lowBalanceNotifiedAt) continue;
        if (await this.connections.balanceLow(connection, data, now))
          notified++;
      } catch (error) {
        this.logger.error(
          `SMS balance check failed: locationId=${connection.locationId}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
    await this.connections.purgeSnapshots(now).catch((error: unknown) => {
      this.logger.error(
        'SMS balance snapshots purge failed',
        error instanceof Error ? error.stack : String(error),
      );
    });
    if (notified) this.logger.log(`SMS low balance events: count=${notified}`);
    return notified;
  }

  /** Exact by the message count when the service gives it, else by the snapshots; null: unknown. */
  private async forecast(
    connection: SmsConnection,
    balance: SmsBalance,
    segments: number,
    now: Date,
  ): Promise<{
    daysLeft: number;
    data: DomainEventData<typeof SmsBalanceLow>;
  } | null> {
    if (balance.sms !== null) {
      const daysLeft = smsDaysLeft(balance, segments);
      return daysLeft === null
        ? null
        : {
            daysLeft,
            data: { smsLeft: balance.sms, moneyLeft: balance.money, daysLeft },
          };
    }
    if (balance.credits === null) return null;
    const daysLeft = creditsDaysLeft(
      Number(balance.credits),
      await this.connections.snapshotsOf(connection.id, now),
    );
    return daysLeft === null
      ? null
      : { daysLeft, data: { smsLeft: null, moneyLeft: null, daysLeft } };
  }
}
