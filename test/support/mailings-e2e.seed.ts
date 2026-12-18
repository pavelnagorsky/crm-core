import {
  BookingChannel,
  BookingChannelStatus,
  BookingPalette,
  BookingStatus,
  Prisma,
  SmsConnectionStatus,
  SmsProviderKind,
} from '@prisma/client';

/**
 * Throwaway data of the mailings e2e specs: an own brand with own locations, staff, services,
 * clients with fake phones (+37500000xxxx) and fake emails (example.invalid). Nothing of the real
 * brands of the local copy is read or written.
 */
type Tx = Prisma.TransactionClient;

export const MAILINGS_E2E_MARK = 'mailings e2e';
export const TIMEZONE = 'Europe/Minsk';
const HOUR = 3_600_000;

const suffix = () => Math.random().toString(36).slice(2, 10);

export async function seedBrand(tx: Tx, name = MAILINGS_E2E_MARK) {
  const brand = await tx.brand.create({ data: { name } });
  const user = await tx.user.create({
    data: {
      firstName: 'Анна',
      lastName: 'Владелец',
      email: `mailings-${suffix()}@example.invalid`,
    },
  });
  return { brand, user };
}

export async function seedLocation(
  tx: Tx,
  brandId: string,
  options: { name: string; sms?: boolean; page?: boolean; createdAt?: Date },
) {
  const location = await tx.location.create({
    data: {
      brandId,
      name: options.name,
      countryCode: 'BY',
      currency: 'BYN',
      timezone: TIMEZONE,
      ...(options.createdAt ? { createdAt: options.createdAt } : {}),
    },
  });
  if (options.sms ?? true)
    await tx.smsConnection.create({
      data: {
        locationId: location.id,
        provider: SmsProviderKind.ROCKET_SMS,
        login: 'e2e',
        secret: 'e2e',
        sender: 'Salon',
        status: SmsConnectionStatus.ACTIVE,
        checkedAt: new Date(),
      },
    });
  const page =
    (options.page ?? true)
      ? await seedPage(tx, location.id, BookingChannelStatus.PUBLISHED)
      : null;
  const staff = await tx.staff.create({
    data: { kind: 'PERSON', locationId: location.id, name: 'Ольга Мастер' },
  });
  return { location, page, staff };
}

export function seedPage(
  tx: Tx,
  locationId: string,
  status: BookingChannelStatus,
) {
  return tx.bookingPage.create({
    data: {
      locationId,
      title: 'Запись',
      slug: `e2e-mail-${suffix()}`,
      status,
      palette: BookingPalette.INK,
      headline: 'Запись',
      showStaff: true,
      showBranding: true,
      publishedAt:
        status === BookingChannelStatus.PUBLISHED ? new Date() : null,
    },
  });
}

export function seedService(
  tx: Tx,
  locationId: string,
  title: string,
  repeatIntervalDays: number | null,
) {
  return tx.service.create({
    data: {
      performerKind: 'PERSON',
      durationMode: 'FIXED',
      locationId,
      title,
      price: 40,
      durationMinutes: 60,
      repeatIntervalDays,
    },
  });
}

/** Phones of one run differ: a random start, then one by one. */
let phoneSerial = Math.floor(Math.random() * 10_000);

export function seedClient(
  tx: Tx,
  brandId: string,
  firstName: string,
  extra: Partial<Prisma.ClientUncheckedCreateInput> = {},
) {
  phoneSerial = (phoneSerial + 1) % 10_000;
  return tx.client.create({
    data: {
      brandId,
      firstName,
      lastName: 'Тест',
      phone: `+37500000${String(phoneSerial).padStart(4, '0')}`,
      ...extra,
    },
  });
}

/** A booking of the client with one service: COMPLETED by default (a visit). */
export async function seedBooking(
  tx: Tx,
  input: {
    locationId: string;
    clientId: string;
    serviceId: string;
    serviceTitle: string;
    staffId: string;
    startAt: Date;
    status?: BookingStatus;
    createdAt?: Date;
    chargedPrice?: number;
    customPrice?: number | null;
  },
) {
  const endAt = new Date(input.startAt.getTime() + HOUR);
  const price = input.chargedPrice ?? 40;
  return tx.booking.create({
    data: {
      number: Math.floor(Math.random() * 1_000_000_000) + 1,
      locationId: input.locationId,
      clientId: input.clientId,
      startAt: input.startAt,
      endAt,
      status: input.status ?? BookingStatus.COMPLETED,
      channel: BookingChannel.MANUAL,
      clientFirstName: 'Клиент',
      clientLastName: 'Тест',
      createdAt:
        input.createdAt ?? new Date(input.startAt.getTime() - 24 * HOUR),
      items: {
        create: {
          staffKind: 'PERSON',
          locationId: input.locationId,
          serviceId: input.serviceId,
          staffId: input.staffId,
          startAt: input.startAt,
          endAt,
          stage: 0,
          serviceTitle: input.serviceTitle,
          serviceDuration: 60,
          basePrice: price,
          staffPrice: price,
          listPrice: price,
          discountTotal: 0,
          chargedPrice: price,
          customPrice: input.customPrice ?? null,
          staffName: 'Ольга Мастер',
        },
      },
    },
  });
}

/** 12:00 in Minsk of a calendar day. */
export function minskNoon(day: string): Date {
  return new Date(`${day}T09:00:00.000Z`);
}
