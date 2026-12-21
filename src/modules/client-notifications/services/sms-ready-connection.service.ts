import { Injectable } from '@nestjs/common';
import { Prisma, SmsConnectionStatus } from '@prisma/client';
import { SmsConnectionFacade } from '../../sms-connection/sms-connection.facade.js';
import { ReadySmsConnection } from '../interfaces/ready-sms-connection.interface.js';

/** The connection of a location when SMS can go out now. */
@Injectable()
export class SmsReadyConnectionService {
  constructor(private readonly connections: SmsConnectionFacade) {}

  /** ACTIVE with a sender name, otherwise null. */
  async find(
    locationId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<ReadySmsConnection | null> {
    const connection = await this.connections.active(locationId, tx);
    if (
      !connection ||
      connection.status !== SmsConnectionStatus.ACTIVE ||
      !connection.sender
    )
      return null;
    return { ...connection, sender: connection.sender };
  }
}
