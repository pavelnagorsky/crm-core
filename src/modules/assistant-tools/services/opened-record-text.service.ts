import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BookingsFacade } from '../../bookings/bookings.facade.js';
import { BookingAccessService } from '../../bookings/services/booking-access.service.js';
import { canReadBrandClients } from '../../access/utils/can-read-brand-clients.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { LocaleService } from '../../../shared/i18n/locale.service.js';
import { ToolContext } from '../interfaces/tool-context.interface.js';
import { bookingLine } from '../tools/operations/booking-line.js';
import { clientLine } from '../tools/insights/client-line.js';

/** The booking or the client the person has open, as a line of a tool; null: gone or not theirs to see any more. */
@Injectable()
export class OpenedRecordText {
  constructor(
    private readonly bookings: BookingsFacade,
    private readonly access: BookingAccessService,
    private readonly clients: ClientsService,
    private readonly locations: LocationService,
    private readonly locale: LocaleService,
  ) {}

  booking(
    locationId: string,
    bookingId: string,
    { user, now }: ToolContext,
  ): Promise<string | null> {
    return orNothing(async () => {
      const [booking, location] = await Promise.all([
        this.bookings.findByIdInLocation(locationId, bookingId),
        this.locations.findById(locationId),
      ]);
      await this.access.assertRead(user, booking);
      return bookingLine(booking, {
        timezone: location.timezone,
        currency: location.currency,
        now,
        withDay: true,
        statuses: this.locale.get().assistantBookingStatus,
      });
    });
  }

  client(
    brandId: string,
    clientId: string,
    { user }: ToolContext,
  ): Promise<string | null> {
    if (!canReadBrandClients(user, brandId)) return Promise.resolve(null);
    return orNothing(async () =>
      clientLine({
        ...(await this.clients.findInBrand(brandId, clientId)),
        phone: null,
      }),
    );
  }
}

async function orNothing(read: () => Promise<string>): Promise<string | null> {
  try {
    return await read();
  } catch (error) {
    if (
      error instanceof NotFoundException ||
      error instanceof ForbiddenException
    )
      return null;
    throw error;
  }
}
