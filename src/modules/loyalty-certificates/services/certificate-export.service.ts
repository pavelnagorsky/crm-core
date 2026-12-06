import { certificateValidUntilOf } from '../../loyalty/rules/certificate-columns.rules.js';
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
import { formatCertificateCode } from '../../loyalty/rules/certificate-code.rules.js';
import { isAccountExpiringSoon } from '../../loyalty/rules/certificate-validity.rules.js';
import { CertificateFilter } from '../interfaces/certificate-filter.interface.js';
import { CertificateRow } from '../interfaces/certificate-row.interface.js';
import { certificateDayLabel } from '../rules/certificate-notice.rules.js';
import { CertificateReadService } from './certificate-read.service.js';

type CertificateExportRow = {
  code: string;
  serialNumber: number;
  name: string;
  status: string;
  initialAmount: number;
  balance: number;
  currency: string;
  issuedAt: string;
  validUntil: string;
  soldLocation: string;
  clientName: string;
  clientPhone: string;
};

/** The certificate list as a spreadsheet: the columns of the list, the same search and filters. */
@Injectable()
export class CertificateExportService {
  constructor(
    private readonly reads: CertificateReadService,
    private readonly locale: LocaleService,
    private readonly exports: ExportService,
  ) {}

  async file(
    brandId: string,
    filter: CertificateFilter,
    lang = DEFAULT_LANG,
  ): Promise<XlsxFile> {
    const text = this.locale.get(lang).documents.certificates;
    const now = new Date();
    const columns: XlsxColumn<CertificateExportRow>[] = [
      { header: text.code, key: 'code', width: 14 },
      { header: text.serialNumber, key: 'serialNumber', width: 10 },
      { header: text.name, key: 'name', width: 28 },
      { header: text.status, key: 'status', width: 16 },
      { header: text.initialAmount, key: 'initialAmount', width: 14 },
      { header: text.balance, key: 'balance', width: 14 },
      { header: text.currency, key: 'currency', width: 10 },
      { header: text.issuedAt, key: 'issuedAt', width: 14 },
      { header: text.validUntil, key: 'validUntil', width: 14 },
      { header: text.soldLocation, key: 'soldLocation', width: 28 },
      { header: text.clientName, key: 'clientName', width: 28 },
      { header: text.clientPhone, key: 'clientPhone', width: 18 },
    ];
    return this.exports.table<CertificateRow, CertificateExportRow>({
      basename: 'certificates',
      sheet: text.sheet,
      columns,
      page: (after, take) =>
        this.reads.exportPage(brandId, filter, now, after, take),
      mapRows: (items) => items.map((row) => this.toRow(row, text, now)),
    });
  }

  private toRow(
    row: CertificateRow,
    text: DocumentMessages['certificates'],
    now: Date,
  ): CertificateExportRow {
    return {
      code: formatCertificateCode(row.code ?? ''),
      serialNumber: row.serialNumber ?? 0,
      name: row.name,
      status: this.statusLabel(row, text, now),
      initialAmount: Number(MoneyUtils.format(row.initialAmount)),
      balance: Number(MoneyUtils.format(row.balance)),
      currency: row.currency,
      issuedAt: certificateDayLabel(
        TimeUtils.zonedDateStr(row.issuedAt, row.timezone),
      ),
      validUntil: certificateDayLabel(certificateValidUntilOf(row)),
      soldLocation: row.soldLocation.name,
      clientName: row.client
        ? `${row.client.firstName} ${row.client.lastName}`.trim()
        : '',
      clientPhone: row.client?.phone ?? '',
    };
  }

  private statusLabel(
    row: CertificateRow,
    text: DocumentMessages['certificates'],
    now: Date,
  ): string {
    if (isAccountExpiringSoon(row, now)) return text.statusExpiring;
    switch (row.status) {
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
}
