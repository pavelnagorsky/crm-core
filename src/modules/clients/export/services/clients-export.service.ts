import { Injectable } from '@nestjs/common';
import { Client } from '@prisma/client';
import { trafficSourceLabel } from '../../../booking-traffic/rules/traffic-source-label.js';
import { ExportService } from '../../../../shared/export/export.service.js';
import {
  DEFAULT_LANG,
  LocaleService,
} from '../../../../shared/i18n/locale.service.js';
import { DocumentMessages } from '../../../../shared/interfaces/document-messages.interface.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { XlsxColumn } from '../../../../shared/xlsx/interfaces/xlsx-column.interface.js';
import { XlsxFile } from '../../../../shared/xlsx/interfaces/xlsx-file.interface.js';
import { ClientsService } from '../../services/clients.service.js';
import { ClientExportRequestDto } from '../dto/client-export-request.dto.js';

type ClientRow = {
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  birthDate: string;
  gender: string;
  notes: string;
  acquisitionSource: string;
  servicesDiscountPercent: string;
  productsDiscountPercent: string;
};

@Injectable()
export class ClientsExportService {
  constructor(
    private readonly clientsService: ClientsService,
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
    const filter: ClientExportRequestDto = {
      search: dto.search,
      orderBy: dto.orderBy,
      orderDirection: dto.orderDirection,
    };
    return this.exports.table<Client, ClientRow>({
      basename: 'clients',
      sheet: text.sheet,
      columns,
      page: (after, take) =>
        this.clientsService.exportPage(brandId, filter, after, take),
      mapRows: (items) =>
        items.map((client) => this.toRow(client, text, messages.trafficSource)),
    });
  }

  private toRow(
    client: Client,
    text: DocumentMessages['clients'],
    sources: Record<string, string>,
  ): ClientRow {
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
