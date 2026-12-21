import { Injectable } from '@nestjs/common';
import { Prisma, SmsProviderKind } from '@prisma/client';
import { SmsServiceError } from '../../shared/sms/enums/sms-service-error.enum.js';
import { SmsConnectionDto } from './dto/sms-connection.dto.js';
import { ActiveSmsConnection } from './interfaces/active-sms-connection.interface.js';
import { SmsConnectionHealth } from './interfaces/sms-connection-health.interface.js';
import { SmsConnectionService } from './services/sms-connection.service.js';

/** What client notifications need from a location's SMS connection. */
@Injectable()
export class SmsConnectionFacade {
  constructor(private readonly connections: SmsConnectionService) {}

  /** The gateway with the stored credentials; null without a connection. Check `status` and `sender` before sending. */
  active(
    locationId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<ActiveSmsConnection | null> {
    return this.connections.active(locationId, tx);
  }

  /**
   * The service refused a message for a reason that hits every message: a refused login stops
   * sending, staff who can fix it hear once per breakdown.
   */
  serviceFailed(
    locationId: string,
    provider: SmsProviderKind,
    error: SmsServiceError,
  ): Promise<void> {
    return this.connections.serviceFailed(locationId, provider, error);
  }

  /** The service took a message: a later breakdown is told again. */
  serviceWorks(locationId: string): Promise<void> {
    return this.connections.serviceWorks(locationId);
  }

  /** For GET client-notifications: with the balance, asked from the service. */
  async view(locationId: string): Promise<SmsConnectionDto | null> {
    const found = await this.connections.view(locationId);
    return found && SmsConnectionDto.fromConnection(found);
  }

  hasActive(locationId: string): Promise<boolean> {
    return this.connections.hasActive(locationId);
  }

  health(locationId: string): Promise<SmsConnectionHealth> {
    return this.connections.health(locationId);
  }
}
