import { Injectable } from '@nestjs/common';
import { ClientBotChat, Prisma } from '@prisma/client';
import { canonicalPhone } from '../../../shared/phone/canonical-phone.js';
import { ClientBotChats } from '../../client-bot/services/client-bot-chats.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { MessageBooking } from '../interfaces/message-booking.interface.js';
import { SeriesNoticeClient } from '../interfaces/series-notice-client.interface.js';

/** The chat of a client in the bot of the salon that can carry a message now. */
@Injectable()
export class NoticeChats {
  constructor(
    private readonly chats: ClientBotChats,
    private readonly locations: LocationService,
  ) {}

  ofBooking(
    booking: Pick<
      MessageBooking,
      'id' | 'locationId' | 'clientId' | 'clientPhone'
    >,
    tx?: Prisma.TransactionClient,
  ): Promise<ClientBotChat | null> {
    return this.find(
      booking.locationId,
      {
        phone: booking.clientPhone,
        clientId: booking.clientId,
        bookingId: booking.id ?? undefined,
      },
      tx,
    );
  }

  ofClient(
    locationId: string,
    client: Pick<SeriesNoticeClient, 'id' | 'phone'>,
    tx?: Prisma.TransactionClient,
  ): Promise<ClientBotChat | null> {
    return this.find(
      locationId,
      { phone: client.phone, clientId: client.id },
      tx,
    );
  }

  private async find(
    locationId: string,
    to: { phone: string | null; clientId: string | null; bookingId?: string },
    tx?: Prisma.TransactionClient,
  ): Promise<ClientBotChat | null> {
    const { brandId } = await this.locations.getBookingSettings(locationId, tx);
    return this.chats.findForNews(
      brandId,
      { ...to, phone: to.phone && canonicalPhone(to.phone) },
      tx,
    );
  }
}
