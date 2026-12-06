import { Injectable } from '@nestjs/common';
import { LoyaltyAccountStatus } from '@prisma/client';
import { ExportService } from '../../../shared/export/export.service.js';
import {
  DEFAULT_LANG,
  LocaleService,
} from '../../../shared/i18n/locale.service.js';
import { DocumentMessages } from '../../../shared/interfaces/document-messages.interface.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { XlsxColumn } from '../../../shared/xlsx/interfaces/xlsx-column.interface.js';
import { XlsxFile } from '../../../shared/xlsx/interfaces/xlsx-file.interface.js';
import { certificateDayLabel } from '../../loyalty-certificates/rules/certificate-notice.rules.js';
import { AbonementBriefDto } from '../dto/abonement-brief.dto.js';
import { AbonementFilter } from '../interfaces/abonement-filter.interface.js';
import { AbonementRowView } from '../interfaces/abonement-row-view.interface.js';
import { AbonementReadService } from './abonement-read.service.js';

type AbonementExportRow = {
  serialNumber: number;
  name: string;
  status: string;
  initialVisits: number;
  balance: number;
  reserved: number;
  price: number;
  currency: string;
  issuedAt: string;
  validFrom: string;
  validUntil: string;
  soldLocation: string;
  clientName: string;
  clientPhone: string;
};

type Text = DocumentMessages['abonements'];

/** The abonement list as a spreadsheet: the columns of the list, the same search and filters. */
@Injectable()
export class AbonementExportService {
  constructor(
    private readonly reads: AbonementReadService,
    private readonly locale: LocaleService,
    private readonly exports: ExportService,
  ) {}

  async file(
    brandId: string,
    filter: AbonementFilter,
    lang = DEFAULT_LANG,
  ): Promise<XlsxFile> {
    const text = this.locale.get(lang).documents.abonements;
    const now = new Date();
    const columns: XlsxColumn<AbonementExportRow>[] = [
      { header: text.serialNumber, key: 'serialNumber', width: 10 },
      { header: text.name, key: 'name', width: 28 },
      { header: text.status, key: 'status', width: 16 },
      { header: text.initialVisits, key: 'initialVisits', width: 10 },
      { header: text.balance, key: 'balance', width: 10 },
      { header: text.reserved, key: 'reserved', width: 10 },
      { header: text.price, key: 'price', width: 12 },
      { header: text.currency, key: 'currency', width: 10 },
      { header: text.issuedAt, key: 'issuedAt', width: 14 },
      { header: text.validFrom, key: 'validFrom', width: 14 },
      { header: text.validUntil, key: 'validUntil', width: 14 },
      { header: text.soldLocation, key: 'soldLocation', width: 28 },
      { header: text.clientName, key: 'clientName', width: 28 },
      { header: text.clientPhone, key: 'clientPhone', width: 18 },
    ];
    return this.exports.table<AbonementRowView, AbonementExportRow>({
      basename: 'abonements',
      sheet: text.sheet,
      columns,
      page: (after, take) =>
        this.reads.exportPage(brandId, filter, now, after?.row ?? null, take),
      mapRows: (items) => items.map((view) => this.toRow(view, text)),
    });
  }

  private toRow(view: AbonementRowView, text: Text): AbonementExportRow {
    const { row } = view;
    const brief = AbonementBriefDto.fill(new AbonementBriefDto(), view);
    return {
      serialNumber: brief.serialNumber,
      name: brief.name,
      status: statusLabel(brief, text),
      initialVisits: brief.initialVisits,
      balance: brief.balance,
      reserved: brief.reserved,
      price: Number(MoneyUtils.format(row.abonement?.price ?? 0)),
      currency: row.currency,
      issuedAt: certificateDayLabel(TimeUtils.zonedDateStr(row.issuedAt, row.timezone)),
      validFrom: brief.validFrom ? certificateDayLabel(brief.validFrom) : '',
      validUntil: brief.validUntil ? certificateDayLabel(brief.validUntil) : '',
      soldLocation: row.soldLocation.name,
      clientName: row.client ? `${row.client.firstName} ${row.client.lastName}`.trim() : '',
      clientPhone: row.client?.phone ?? '',
    };
  }
}

function statusLabel(brief: AbonementBriefDto, text: Text): string {
  if (brief.frozenUntil) return text.statusFrozen;
  if (brief.notStarted) return text.statusNotStarted;
  if (brief.expiringSoon) return text.statusExpiring;
  switch (brief.status) {
    case LoyaltyAccountStatus.ACTIVE:
      return text.statusActive;
    case LoyaltyAccountStatus.USED:
      return text.statusUsed;
    case LoyaltyAccountStatus.EXPIRED:
      return text.statusExpired;
    case LoyaltyAccountStatus.VOIDED:
      return text.statusVoided;
  }
}
