import {
  BadRequestException,
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import {
  Prisma,
  SmsConnection,
  SmsConnectionStatus,
  SmsProviderKind,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { createSmsGateway } from '../../../shared/sms/create-sms-gateway.js';
import { SmsServiceError } from '../../../shared/sms/enums/sms-service-error.enum.js';
import { SmsBalance } from '../../../shared/sms/interfaces/sms-balance.interface.js';
import { SmsCredentials } from '../../../shared/sms/interfaces/sms-credentials.interface.js';
import { SmsGateway } from '../../../shared/sms/interfaces/sms-gateway.interface.js';
import { SmsSender } from '../../../shared/sms/interfaces/sms-sender.interface.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { SYSTEM_ACTOR } from '../../domain-events/constants/system-actor.js';
import { DomainEventData } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import {
  SmsBalanceLow,
  SmsServiceFailed,
} from '../events/sms-connection.events.js';
import { SMS_DEFAULT_REMINDERS } from '../constants/sms-default-reminders.constants.js';
import { SMS_TAKEN_STATUSES } from '../constants/sms-taken-statuses.constants.js';
import { ActiveSmsConnection } from '../interfaces/active-sms-connection.interface.js';
import { SmsConnectionHealth } from '../interfaces/sms-connection-health.interface.js';
import { SmsConnectionInput } from '../interfaces/sms-connection-input.interface.js';
import { SmsConnectionWithBalance } from '../interfaces/sms-connection-with-balance.interface.js';
import {
  canKeepSecret,
  checkFailure,
  isSenderAllowed,
} from '../rules/sms-connection.rules.js';
import {
  SMS_SNAPSHOT_KEEP_DAYS,
  SMS_SNAPSHOT_WINDOW_DAYS,
  SmsBalanceSnapshotPoint,
  utcDay,
  utcDayBefore,
} from '../rules/sms-balance.rules.js';
import { SmsCredentialsCipher } from './sms-credentials-cipher.service.js';

/** Owns SmsConnection: a location's account at an SMS service, one per location. */
@Injectable()
export class SmsConnectionService {
  private readonly logger = new Logger(SmsConnectionService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly cipher: SmsCredentialsCipher,
    private readonly publisher: DomainEventPublisher,
  ) {}

  /** Logs in and returns the sender names; stores nothing. */
  async check(
    locationId: string,
    input: { provider: SmsProviderKind; login: string; secret?: string },
  ): Promise<SmsSender[]> {
    const secret =
      input.secret ??
      this.storedSecret(
        await this.db.smsConnection.findUnique({ where: { locationId } }),
        input,
      );
    const result = await createSmsGateway(input.provider, {
      login: input.login,
      secret,
    }).check();
    if (!result.ok) throw checkFailure(result.error);
    return result.senders;
  }

  /**
   * Checks the login again and replaces the connection. The first connection of a location also creates its
   * default reminders, switched off.
   */
  async connect(
    locationId: string,
    input: SmsConnectionInput,
    userId: string,
    now = new Date(),
  ): Promise<SmsConnectionWithBalance> {
    const existing = await this.db.smsConnection.findUnique({
      where: { locationId },
    });
    const secret = input.secret ?? this.storedSecret(existing, input);
    const credentials = { login: input.login, secret };
    const gateway = createSmsGateway(input.provider, credentials);
    const result = await gateway.check();
    if (!result.ok) throw checkFailure(result.error);
    if (!isSenderAllowed(input.sender, result.senders))
      throw new AppException(ErrorCode.SMS_SENDER_NOT_AVAILABLE);

    const data = {
      provider: input.provider,
      login: input.login,
      secret: this.cipher.encrypt(secret),
      sender: input.sender,
      status: SmsConnectionStatus.ACTIVE,
      checkedAt: now,
      connectedById: userId,
      // Entered again: the next breakdown is news.
      failureNotifiedAt: null,
    };
    const connection = await this.db.$transaction(async (tx) => {
      const saved = await tx.smsConnection.upsert({
        where: { locationId },
        create: { locationId, ...data },
        update: data,
      });
      // The reminders belong to client notifications; created here so they appear with the first connection.
      const reminders = await tx.locationSmsReminder.count({
        where: { locationId },
      });
      if (reminders === 0)
        await tx.locationSmsReminder.createMany({
          data: SMS_DEFAULT_REMINDERS.map((reminder) => ({
            ...reminder,
            locationId,
          })),
          skipDuplicates: true,
        });
      return saved;
    });
    return { connection, balance: await gateway.balance() };
  }

  /** Settings, reminders and the log stay. */
  async disconnect(locationId: string): Promise<void> {
    await this.db.smsConnection.deleteMany({ where: { locationId } });
  }

  async active(
    locationId: string,
    db: Prisma.TransactionClient = this.db,
  ): Promise<ActiveSmsConnection | null> {
    const connection = await db.smsConnection.findUnique({
      where: { locationId },
    });
    if (!connection) return null;
    const readable = await this.readable(connection);
    return {
      gateway: readable.gateway,
      provider: readable.connection.provider,
      sender: readable.connection.sender,
      status: readable.connection.status,
    };
  }

  async health(locationId: string): Promise<SmsConnectionHealth> {
    const connection = await this.db.smsConnection.findUnique({
      where: { locationId },
      select: {
        status: true,
        failureNotifiedAt: true,
        lowBalanceNotifiedAt: true,
      },
    });
    return {
      status: connection?.status ?? null,
      lowBalance: connection?.lowBalanceNotifiedAt !== null && connection !== null,
      serviceFailed: connection?.failureNotifiedAt !== null && connection !== null,
    };
  }

  /** The service refused the login while sending: sending stops until the credentials are entered again. */
  async markAuthFailed(
    locationId: string,
    tx: Prisma.TransactionClient = this.db,
  ): Promise<void> {
    await tx.smsConnection.updateMany({
      where: { locationId, status: SmsConnectionStatus.ACTIVE },
      data: { status: SmsConnectionStatus.AUTH_FAILED },
    });
  }

  /**
   * The service refused a message for a reason that hits every message. A refused login stops
   * sending. `SmsServiceFailed` is published once per breakdown: only the call that sets
   * `failureNotifiedAt` publishes it, in the same transaction, so parallel workers publish once.
   */
  async serviceFailed(
    locationId: string,
    provider: SmsProviderKind,
    error: SmsServiceError,
    now = new Date(),
  ): Promise<void> {
    await this.db.$transaction(async (tx) => {
      if (error === SmsServiceError.AUTH_FAILED)
        await this.markAuthFailed(locationId, tx);
      const { count } = await tx.smsConnection.updateMany({
        where: { locationId, provider, failureNotifiedAt: null },
        data: { failureNotifiedAt: now },
      });
      if (count)
        await this.publisher.publish(tx, SmsServiceFailed, {
          locationId,
          actor: SYSTEM_ACTOR,
          data: { provider, error },
          occurredAt: now,
        });
    });
  }

  /** The service took a message: the breakdown, if any, is over. */
  async serviceWorks(locationId: string): Promise<void> {
    await this.db.smsConnection.updateMany({
      where: { locationId, failureNotifiedAt: { not: null } },
      data: { failureNotifiedAt: null },
    });
  }

  /** Active connections of active locations, for the daily balance check. */
  listActive(): Promise<SmsConnection[]> {
    return this.db.smsConnection.findMany({
      where: {
        status: SmsConnectionStatus.ACTIVE,
        location: ACTIVE_LOCATION_WHERE,
      },
    });
  }

  /**
   * Message parts the services took since `since`, by location. Reads the SMS log of
   * client-notifications directly: that module depends on this one, a call back would be a cycle.
   */
  async sentSegments(
    locationIds: string[],
    since: Date,
  ): Promise<Map<string, number>> {
    if (!locationIds.length) return new Map();
    const rows = await this.db.smsMessage.groupBy({
      by: ['locationId'],
      where: {
        locationId: { in: locationIds },
        sentAt: { gte: since },
        status: { in: [...SMS_TAKEN_STATUSES] },
      },
      _sum: { segments: true },
    });
    return new Map(rows.map((row) => [row.locationId, row._sum.segments ?? 0]));
  }

  /** Today's balance of the connection; asked again the same day it replaces the first. */
  async saveSnapshot(
    connectionId: string,
    credits: string,
    now = new Date(),
  ): Promise<void> {
    const day = utcDay(now);
    await this.db.smsBalanceSnapshot.upsert({
      where: { connectionId_day: { connectionId, day } },
      create: { connectionId, day, credits },
      update: { credits },
    });
  }

  /** Snapshots of the last 30 days, today included. */
  async snapshotsOf(
    connectionId: string,
    now = new Date(),
  ): Promise<SmsBalanceSnapshotPoint[]> {
    const rows = await this.db.smsBalanceSnapshot.findMany({
      where: {
        connectionId,
        day: { gte: utcDayBefore(now, SMS_SNAPSHOT_WINDOW_DAYS) },
      },
      orderBy: { day: 'asc' },
    });
    return rows.map((row) => ({ day: row.day, credits: Number(row.credits) }));
  }

  /** Drops snapshots older than 45 days. */
  async purgeSnapshots(now = new Date()): Promise<void> {
    await this.db.smsBalanceSnapshot.deleteMany({
      where: {
        day: { lt: utcDayBefore(now, SMS_SNAPSHOT_KEEP_DAYS) },
      },
    });
  }

  /** Null when the service did not answer or the connection cannot be used. */
  async balanceOf(stored: SmsConnection): Promise<SmsBalance | null> {
    const { connection, gateway } = await this.readable(stored);
    return connection.status === SmsConnectionStatus.ACTIVE
      ? gateway.balance()
      : null;
  }

  /**
   * The balance dropped below the threshold. `SmsBalanceLow` is published once per drop: only
   * the call that sets `lowBalanceNotifiedAt` publishes it, in the same transaction.
   */
  balanceLow(
    connection: Pick<SmsConnection, 'id' | 'locationId'>,
    data: DomainEventData<typeof SmsBalanceLow>,
    now = new Date(),
  ): Promise<boolean> {
    return this.db.$transaction(async (tx) => {
      const { count } = await tx.smsConnection.updateMany({
        where: { id: connection.id, lowBalanceNotifiedAt: null },
        data: { lowBalanceNotifiedAt: now },
      });
      if (!count) return false;
      await this.publisher.publish(tx, SmsBalanceLow, {
        locationId: connection.locationId,
        actor: SYSTEM_ACTOR,
        data,
        occurredAt: now,
      });
      return true;
    });
  }

  /** The balance lasts long enough again: the next drop is announced. */
  async balanceRestored(connectionId: string): Promise<void> {
    await this.db.smsConnection.updateMany({
      where: { id: connectionId, lowBalanceNotifiedAt: { not: null } },
      data: { lowBalanceNotifiedAt: null },
    });
  }

  /** With the balance, asked only from an active connection. */
  async view(locationId: string): Promise<SmsConnectionWithBalance | null> {
    const stored = await this.db.smsConnection.findUnique({
      where: { locationId },
    });
    if (!stored) return null;
    const { connection, gateway } = await this.readable(stored);
    return {
      connection,
      balance:
        connection.status === SmsConnectionStatus.ACTIVE
          ? await gateway.balance()
          : null,
    };
  }

  async hasActive(locationId: string): Promise<boolean> {
    const count = await this.db.smsConnection.count({
      where: { locationId, status: SmsConnectionStatus.ACTIVE },
    });
    return count > 0;
  }

  private storedSecret(
    existing: SmsConnection | null,
    input: Pick<SmsConnectionInput, 'provider' | 'login'>,
  ): string {
    if (!existing || !canKeepSecret(existing, input))
      throw new BadRequestException(
        'secret is required for another provider or login',
      );
    const secret = this.decrypt(existing);
    if (secret === null)
      throw new AppException(ErrorCode.SMS_AUTH_FAILED, HttpStatus.BAD_REQUEST);
    return secret;
  }

  private decrypt(connection: SmsConnection): string | null {
    try {
      return this.cipher.decrypt(connection.secret);
    } catch (error: unknown) {
      this.logger.warn(
        `SMS secret of location ${connection.locationId} cannot be read: ${(error as Error).message}`,
      );
      return null;
    }
  }

  /**
   * The gateway of a stored connection. A secret encrypted with another key is lost: the connection becomes
   * AUTH_FAILED and the location enters the credentials again; its gateway is never used to send.
   */
  private async readable(
    connection: SmsConnection,
  ): Promise<{ connection: SmsConnection; gateway: SmsGateway }> {
    const secret = this.decrypt(connection);
    if (secret === null && connection.status === SmsConnectionStatus.ACTIVE)
      await this.serviceFailed(
        connection.locationId,
        connection.provider,
        SmsServiceError.AUTH_FAILED,
      );
    return {
      connection:
        secret === null
          ? { ...connection, status: SmsConnectionStatus.AUTH_FAILED }
          : connection,
      gateway: createSmsGateway(connection.provider, {
        login: connection.login,
        secret: secret ?? '',
      }),
    };
  }
}
