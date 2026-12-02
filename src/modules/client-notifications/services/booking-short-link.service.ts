import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { IFrontendConfig } from '../../../config/interfaces/frontend-config.interface.js';
import { DatabaseService } from '../../../database/database.service.js';
import {
  isShortLinkCode,
  shortLinkCode,
  shortLinkHost,
  shortLinkOrigin,
  shortLinkSample,
  shortLinkUrl,
} from '../rules/sms-link.rules.js';

type Db = Prisma.TransactionClient;

/** A random code repeats about once in 62^7 tries; a few retries are plenty. */
const CREATE_ATTEMPTS = 5;

/** Owns BookingShortLink: one stable short code per booking for `{link}` in SMS. */
@Injectable()
export class BookingShortLinkService {
  private readonly host: string;
  /** `https://klendo.by`: the scheme of the frontend domain for full links. */
  private readonly origin: string;

  constructor(
    private readonly db: DatabaseService,
    config: ConfigService,
  ) {
    const domain = config.get<IFrontendConfig>('frontend')!.domain;
    this.host = shortLinkHost(domain);
    this.origin = shortLinkOrigin(domain);
  }

  /** The `{link}` value of a booking; the code is created on first use. */
  async url(bookingId: string, tx: Db = this.db): Promise<string> {
    return shortLinkUrl(this.host, await this.getOrCreate(bookingId, tx));
  }

  /** The short link with the scheme, for a QR code and messengers; the code is created on first use. */
  async absoluteUrl(bookingId: string): Promise<string> {
    return shortLinkUrl(this.origin, await this.getOrCreate(bookingId));
  }

  /** A link of the real length for the length check. */
  sample(): string {
    return shortLinkSample(this.host);
  }

  /**
   * The code of the booking, created once. ON CONFLICT DO NOTHING keeps `tx` usable on
   * a taken code or a parallel insert for the same booking.
   */
  async getOrCreate(bookingId: string, tx: Db = this.db): Promise<string> {
    for (let attempt = 0; attempt <= CREATE_ATTEMPTS; attempt++) {
      const existing = await tx.bookingShortLink.findUnique({
        where: { bookingId },
        select: { code: true },
      });
      if (existing) return existing.code;
      if (attempt === CREATE_ATTEMPTS) break;
      await tx.bookingShortLink.createMany({
        data: [{ code: shortLinkCode(), bookingId }],
        skipDuplicates: true,
      });
    }
    throw new Error(`No free short link code: bookingId=${bookingId}`);
  }

  /** Booking id of a code; null when unknown or the booking is deleted. */
  async resolve(code: string): Promise<string | null> {
    if (!isShortLinkCode(code)) return null;
    const row = await this.db.bookingShortLink.findUnique({
      where: { code },
      select: { bookingId: true, booking: { select: { deletedAt: true } } },
    });
    return row && !row.booking.deletedAt ? row.bookingId : null;
  }
}
