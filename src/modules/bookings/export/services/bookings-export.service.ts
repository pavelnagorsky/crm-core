import { Injectable } from '@nestjs/common';
import { BookingTrafficTouch } from '@prisma/client';
import { ExportService } from '../../../../shared/export/export.service.js';
import { labelOf } from '../../../../shared/i18n/label-of.js';
import { trafficSourceLabel } from '../../../booking-traffic/rules/traffic-source-label.js';
import {
  DEFAULT_LANG,
  LocaleService,
} from '../../../../shared/i18n/locale.service.js';
import { I18nLocale } from '../../../../shared/interfaces/i18n-locale.interface.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { XlsxColumn } from '../../../../shared/xlsx/interfaces/xlsx-column.interface.js';
import { XlsxFile } from '../../../../shared/xlsx/interfaces/xlsx-file.interface.js';
import { LocationService } from '../../../location/services/location.service.js';
import { BookingsFacade } from '../../bookings.facade.js';
import { BookingReadService } from '../../services/read/booking-read.service.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { BookingExportRequestDto } from '../dto/booking-export-request.dto.js';

type BookingRow = {
  number: number;
  startAt: string;
  endAt: string;
  status: string;
  channel: string;
  trafficSource: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  clientFirstName: string;
  clientLastName: string;
  clientPhone: string;
  clientEmail: string;
  serviceTitle: string;
  serviceDuration: number;
  price: string;
  staffName: string;
  notes: string;
  internalNotes: string;
  cancellationReason: string;
  createdAt: string;
};

@Injectable()
export class BookingsExportService {
  constructor(
    private readonly bookings: BookingsFacade,
    private readonly locations: LocationService,
    private readonly locale: LocaleService,
    private readonly exports: ExportService,
    private readonly read: BookingReadService,
  ) {}

  async stream(
    locationId: string,
    dto: BookingExportRequestDto,
    lang = DEFAULT_LANG,
  ): Promise<XlsxFile> {
    const messages = this.locale.get(lang);
    const text = messages.documents.bookings;
    const columns: XlsxColumn<BookingRow>[] = [
      { header: '№', key: 'number' },
      { header: text.startAt, key: 'startAt' },
      { header: text.endAt, key: 'endAt' },
      { header: text.status, key: 'status' },
      { header: text.channel, key: 'channel' },
      { header: text.trafficSource, key: 'trafficSource', width: 28 },
      { header: text.utmSource, key: 'utmSource' },
      { header: text.utmMedium, key: 'utmMedium' },
      { header: text.utmCampaign, key: 'utmCampaign' },
      { header: text.clientFirstName, key: 'clientFirstName' },
      { header: text.clientLastName, key: 'clientLastName' },
      { header: text.clientPhone, key: 'clientPhone', width: 18 },
      { header: text.clientEmail, key: 'clientEmail' },
      { header: text.serviceTitle, key: 'serviceTitle' },
      { header: text.serviceDuration, key: 'serviceDuration' },
      { header: text.price, key: 'price' },
      { header: text.staffName, key: 'staffName' },
      { header: text.notes, key: 'notes', width: 40 },
      { header: text.internalNotes, key: 'internalNotes', width: 40 },
      { header: text.cancellationReason, key: 'cancellationReason', width: 40 },
      { header: text.createdAt, key: 'createdAt' },
    ];
    const filter: BookingExportRequestDto = {
      search: dto.search,
      status: dto.status,
      staffIds: dto.staffIds,
      clientId: dto.clientId,
      catalogItemIds: dto.catalogItemIds,
      startFrom: dto.startFrom,
      startTo: dto.startTo,
      createdFrom: dto.createdFrom,
      createdTo: dto.createdTo,
      startDateFrom: dto.startDateFrom,
      startDateTo: dto.startDateTo,
      createdDateFrom: dto.createdDateFrom,
      createdDateTo: dto.createdDateTo,
      channels: dto.channels,
      trafficSources: dto.trafficSources,
      trafficSourceNotSet: dto.trafficSourceNotSet,
      trafficSourceDetail: dto.trafficSourceDetail,
      utmCampaign: dto.utmCampaign,
      newClientsOnly: dto.newClientsOnly,
      orderBy: dto.orderBy,
      orderDirection: dto.orderDirection,
    };
    const { timezone } = await this.locations.getLocale(locationId);
    return this.exports.table<BookingWithItems, BookingRow>({
      basename: 'bookings',
      sheet: text.sheet,
      timezone,
      columns,
      page: (after, take) =>
        this.bookings.exportPage(locationId, filter, after, take),
      mapRows: async (items) => {
        const touches = await this.read.findTrafficTouches(
          items.map((booking) => booking.id),
        );
        return items.flatMap((booking) =>
          this.toRows(booking, touches.get(booking.id), messages, timezone),
        );
      },
    });
  }

  private toRows(
    booking: BookingWithItems,
    touch: BookingTrafficTouch | undefined,
    messages: I18nLocale,
    timezone: string,
  ): BookingRow[] {
    const traffic = {
      trafficSource: trafficSourceLabel(
        messages.trafficSource,
        booking.trafficSource,
        booking.trafficSourceDetail,
      ),
      utmSource: touch?.utmSource ?? '',
      utmMedium: touch?.utmMedium ?? '',
      utmCampaign: touch?.utmCampaign ?? '',
    };
    return booking.items.map((item) => ({
      number: booking.number,
      startAt: TimeUtils.zonedDateTimeStr(booking.startAt, timezone),
      endAt: TimeUtils.zonedDateTimeStr(booking.endAt, timezone),
      status: labelOf(messages.bookingStatus, booking.status),
      channel: labelOf(messages.bookingChannel, booking.channel),
      ...traffic,
      clientFirstName: booking.clientFirstName,
      clientLastName: booking.clientLastName,
      clientPhone: booking.clientPhone ?? '',
      clientEmail: booking.clientEmail ?? '',
      serviceTitle: item.serviceTitle,
      serviceDuration: item.serviceDuration,
      price: MoneyUtils.format(item.customPrice ?? item.chargedPrice),
      staffName: item.staffName,
      notes: booking.notes ?? '',
      internalNotes: booking.internalNotes ?? '',
      cancellationReason: booking.cancellationReason ?? '',
      createdAt: TimeUtils.zonedDateTimeStr(booking.createdAt, timezone),
    }));
  }
}
