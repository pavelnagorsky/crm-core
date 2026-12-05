import { BadRequestException, HttpStatus, Injectable } from '@nestjs/common';
import { Booking, Client, Prisma } from '@prisma/client';
import { TrafficSource } from '../../../../shared/traffic/enums/traffic-source.enum.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { ClientAcquisition } from '../../../clients/interfaces/client-acquisition.interface.js';
import { ClientsService } from '../../../clients/services/clients.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { UpdateBookingDto } from '../../dto/update-booking.dto.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';

/** The client a booking update links, with the contact snapshot the booking stores. */
export interface BookingClientLink {
  clientId: string | null;
  clientFirstName: string;
  clientLastName: string;
  clientPhone: string | null;
  clientEmail: string | null;
}

/**
 * Resolves a client change of a staff booking update, the way a manual booking picks its
 * client: by clientId, anonymous, or found or created by phone (linkClientByPhone).
 */
@Injectable()
export class BookingClientLinkService {
  constructor(
    private readonly clients: ClientsService,
    private readonly locations: LocationService,
  ) {}

  /**
   * Null when the request does not change the client; contact fields then edit the snapshot only.
   * `create: false` (a preview) writes nothing: a phone no client has yet links a new client,
   * which has no history, so it is `clientId: null` there.
   */
  async resolve(
    booking: BookingWithItems,
    dto: UpdateBookingDto,
    { create }: { create: boolean } = { create: true },
  ): Promise<BookingClientLink | null> {
    const anonymous = dto.anonymous === true;
    const byPhone = dto.linkClientByPhone === true;
    const modes = [Boolean(dto.clientId), anonymous, byPhone].filter(Boolean);
    if (modes.length === 0) return null;
    if (modes.length > 1)
      throw new AppException(
        ErrorCode.BOOKING_CLIENT_CONFLICT,
        HttpStatus.BAD_REQUEST,
      );
    if (anonymous)
      return {
        clientId: null,
        clientFirstName: dto.firstName?.trim() ?? '',
        clientLastName: dto.lastName?.trim() ?? '',
        clientPhone: dto.phone?.trim() || null,
        clientEmail: dto.email ?? null,
      };

    const { brandId } = await this.locations.getBookingSettings(
      booking.locationId,
    );
    if (dto.clientId) {
      const picked = await this.clients.findForBooking(brandId, dto.clientId);
      if (!picked)
        throw new AppException(
          ErrorCode.BOOKING_CLIENT_NOT_FOUND,
          HttpStatus.NOT_FOUND,
        );
      return this.fromClient(picked);
    }
    const firstName = dto.firstName?.trim();
    const phone = dto.phone?.trim();
    if (!firstName || !phone)
      throw new BadRequestException('Client first name and phone are required');
    if (!create) {
      const known = await this.clients.findByPhoneForBooking(brandId, phone);
      return known
        ? this.fromClient(known)
        : {
            clientId: null,
            clientFirstName: firstName,
            clientLastName: dto.lastName?.trim() || '',
            clientPhone: phone,
            clientEmail: dto.email ?? null,
          };
    }
    const found = await this.clients.resolveForBooking(
      brandId,
      phone,
      firstName,
      dto.lastName?.trim() || '',
      dto.email,
    );
    return this.fromClient(found);
  }

  /**
   * Inside the update transaction, keeps the clients' first booking right. A booking moved to
   * another client stops acquiring the old one (its earliest booking left acquires it) and
   * acquires the new one if that client has no first booking yet (a client just created by
   * phone). A corrected source of the first booking becomes the client's source.
   */
  async syncAcquisition(
    old: Booking,
    updated: Booking,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const source = updated.trafficSource as TrafficSource | null;
    if (old.clientId !== updated.clientId) {
      if (old.clientId)
        await this.releaseAcquisition(old.clientId, old.id, tx);
      if (updated.clientId)
        await this.clients.recordAcquisition(
          updated.clientId,
          {
            bookingId: updated.id,
            source,
            detail: updated.trafficSourceDetail,
            acquiredAt: updated.createdAt,
          },
          tx,
        );
      return;
    }
    const sourceChanged =
      old.trafficSource !== updated.trafficSource ||
      old.trafficSourceDetail !== updated.trafficSourceDetail;
    if (updated.clientId && sourceChanged)
      await this.clients.syncAcquisitionSource(
        updated.clientId,
        updated.id,
        source,
        updated.trafficSourceDetail,
        tx,
      );
  }

  /**
   * Inside the transaction that deleted the booking or moved it to another client: if it was the
   * client's first booking, the client's earliest booking left (by creation) acquires the client.
   */
  async releaseAcquisition(
    clientId: string,
    bookingId: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    await this.clients.recomputeAcquisition(
      clientId,
      bookingId,
      () => this.firstBooking(clientId, tx),
      tx,
    );
  }

  /** The client's earliest booking that is not deleted, as an acquisition. */
  private async firstBooking(
    clientId: string,
    tx: Prisma.TransactionClient,
  ): Promise<ClientAcquisition | null> {
    const first = await tx.booking.findFirst({
      where: { clientId, deletedAt: null },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        trafficSource: true,
        trafficSourceDetail: true,
        createdAt: true,
      },
    });
    return first
      ? {
          bookingId: first.id,
          source: first.trafficSource as TrafficSource | null,
          detail: first.trafficSourceDetail,
          acquiredAt: first.createdAt,
        }
      : null;
  }

  private fromClient(client: Client): BookingClientLink {
    return {
      clientId: client.id,
      clientFirstName: client.firstName,
      clientLastName: client.lastName,
      clientPhone: client.phone,
      clientEmail: client.email,
    };
  }
}
