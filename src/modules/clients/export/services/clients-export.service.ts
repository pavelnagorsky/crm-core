import { Injectable } from '@nestjs/common';
import { trafficSourceLabel } from '../../../booking-traffic/rules/traffic-source-label.js';
import { ExportService } from '../../../../shared/export/export.service.js';
import {
  DEFAULT_LANG,
  LocaleService,
} from '../../../../shared/i18n/locale.service.js';
import { DocumentMessages } from '../../../../shared/interfaces/document-messages.interface.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { XlsxColumn } from '../../../../shared/xlsx/interfaces/xlsx-column.interface.js';
import { XlsxFile } from '../../../../shared/xlsx/interfaces/xlsx-file.interface.js';
import { LocationService } from '../../../location/services/location.service.js';
import { ClientListEntry } from '../../interfaces/client-list-entry.interface.js';
import { ClientListService } from '../../services/client-list.service.js';
import { ClientExportRequestDto } from '../dto/client-export-request.dto.js';

type ClientRow = {
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  birthDate: string;
  gender: string;
  notes: string;
  visitsCount: number;
  lastVisitAt: string;
  lastStaffName: string;
  nextBookingAt: string;
  spend: string;
  acquisitionSource: string;
  servicesDiscountPercent: string;
  productsDiscountPercent: string;
};

/** The client list as xlsx: the filters, tab and order of the list. */
@Injectable()
export class ClientsExportService {
  constructor(
    private readonly clientList: ClientListService,
    private readonly locations: LocationService,
    private readonly locale: LocaleService,
    private readonly exports: ExportService,
  ) {}

  async stream(
    brandId: string,
    dto: ClientExportRequestDto,
    lang = DEFAULT_LANG,
  ): Promise<XlsxFile> {
    const messages = this.locale.get(lang);
    const text = messages.documents.clients;
    const columns: XlsxColumn<ClientRow>[] = [
      { header: text.firstName, key: 'firstName' },
      { header: text.lastName, key: 'lastName' },
      { header: text.phone, key: 'phone', width: 18 },
      { header: text.email, key: 'email' },
      { header: text.birthDate, key: 'birthDate' },
      { header: text.gender, key: 'gender' },
      { header: text.notes, key: 'notes', width: 40 },
      { header: text.visitsCount, key: 'visitsCount' },
      { header: text.lastVisitAt, key: 'lastVisitAt', width: 18 },
      { header: text.lastStaffName, key: 'lastStaffName', width: 24 },
      { header: text.nextBookingAt, key: 'nextBookingAt', width: 18 },
      {
        header: dto.currency ? `${text.spend}, ${dto.currency}` : text.spend,
        key: 'spend',
        width: 14,
      },
      { header: text.acquisitionSource, key: 'acquisitionSource', width: 28 },
      {
        header: text.servicesDiscountPercent,
        key: 'servicesDiscountPercent',
        width: 18,
      },
      {
        header: text.productsDiscountPercent,
        key: 'productsDiscountPercent',
        width: 18,
      },
    ];
    return this.exports.table<ClientListEntry, ClientRow>({
      basename: 'clients',
      sheet: text.sheet,
      columns,
      page: (after, take) =>
        this.clientList.exportPage(brandId, dto, after, take),
      mapRows: async (entries) => {
        const timezones = await this.timezones(entries);
        return entries.map((entry) =>
          this.toRow(entry, timezones, text, messages.trafficSource),
        );
      },
    });
  }

  /** Zones of the locations of the last and the next visit, to show their times. */
  private async timezones(
    entries: readonly ClientListEntry[],
  ): Promise<Map<string, string>> {
    const locationIds = new Set<string>();
    for (const { activity } of entries) {
      if (activity?.lastVisitLocationId)
        locationIds.add(activity.lastVisitLocationId);
      if (activity?.nextBookingLocationId)
        locationIds.add(activity.nextBookingLocationId);
    }
    const locales = await this.locations.getLocalesByIds([...locationIds]);
    return new Map(
      [...locales].map(([id, locale]) => [id, locale.timezone] as const),
    );
  }

  private toRow(
    { client, activity, spend }: ClientListEntry,
    timezones: ReadonlyMap<string, string>,
    text: DocumentMessages['clients'],
    sources: Record<string, string>,
  ): ClientRow {
    const at = (value: Date | null | undefined, locationId: string | null | undefined) => {
      const timezone = locationId ? timezones.get(locationId) : undefined;
      return value && timezone ? TimeUtils.zonedDateTimeStr(value, timezone) : '';
    };
    return {
      firstName: client.firstName,
      lastName: client.lastName,
      phone: client.phone,
      email: client.email ?? '',
      birthDate: client.birthDate
        ? TimeUtils.dateOnlyStr(client.birthDate)
        : '',
      gender: this.genderLabel(client.gender, text),
      notes: client.notes ?? '',
      visitsCount: activity?.visitsCount ?? 0,
      lastVisitAt: at(activity?.lastVisitAt, activity?.lastVisitLocationId),
      lastStaffName: activity?.lastStaffName ?? '',
      nextBookingAt: at(activity?.nextBookingAt, activity?.nextBookingLocationId),
      spend: spend ? MoneyUtils.format(spend.total) : '',
      acquisitionSource: trafficSourceLabel(
        sources,
        client.acquisitionSource,
        client.acquisitionSourceDetail,
      ),
      servicesDiscountPercent: client.servicesDiscountPercent?.toString() ?? '',
      productsDiscountPercent: client.productsDiscountPercent?.toString() ?? '',
    };
  }

  private genderLabel(
    gender: string | null,
    text: DocumentMessages['clients'],
  ): string {
    if (gender === 'MALE') return text.genderMale;
    if (gender === 'FEMALE') return text.genderFemale;
    return gender ?? '';
  }
}
