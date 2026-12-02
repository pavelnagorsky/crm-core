import { Injectable } from '@nestjs/common';
import { SmsConnectionDto } from './dto/sms-connection.dto.js';
import { ActiveSmsConnection } from './interfaces/active-sms-connection.interface.js';
import { SmsConnectionService } from './services/sms-connection.service.js';

/** What client notifications need from a location's SMS connection. */
@Injectable()
export class SmsConnectionFacade {
  constructor(private readonly connections: SmsConnectionService) {}

  /** The gateway with the stored credentials; null without a connection. Check `status` and `sender` before sending. */
  active(locationId: string): Promise<ActiveSmsConnection | null> {
    return this.connections.active(locationId);
  }

  /** The service refused the login while sending. */
  markAuthFailed(locationId: string): Promise<void> {
    return this.connections.markAuthFailed(locationId);
  }

  /** For GET client-notifications: with the balance, asked from the service. */
  async view(locationId: string): Promise<SmsConnectionDto | null> {
    const found = await this.connections.view(locationId);
    return found && SmsConnectionDto.fromConnection(found);
  }

  hasActive(locationId: string): Promise<boolean> {
    return this.connections.hasActive(locationId);
  }
}
