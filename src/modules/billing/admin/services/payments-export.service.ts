import { Injectable } from '@nestjs/common';
import {
  AiAddonPaymentKind,
  SubscriptionPayment,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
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
import { BrandDirectoryEntry } from '../../../brand/directory/interfaces/brand-directory-entry.interface.js';
import { BrandDirectoryService } from '../../../brand/directory/services/brand-directory.service.js';
import { DEFAULT_ADMIN_TIMEZONE } from '../../../notifications/constants/email-admin.constants.js';
import { PaymentMoneyCalculator } from '../../compute/payment-money.calculator.js';
import { PaymentReference } from '../../compute/payment-reference.js';
import { PaymentFilter } from '../../interfaces/payment-filter.interface.js';
import { PaymentWithMoney } from '../../interfaces/payment-with-money.interface.js';
import { PaymentSort } from '../../interfaces/payment-sort.interface.js';
import { SubscriptionPaymentService } from '../../payments/services/subscription-payment.service.js';

type Labels = DocumentMessages['platformPayments'];

type PaymentExportRow = {
  number: string;
  createdAt: string;
  business: string;
  legalName: string;
  taxId: string;
  purpose: string;
  billingPeriod: string;
  amount: number;
  refundedAmount: number;
  currency: string;
  status: string;
  method: string;
  paidAt: string;
  periodStart: string;
  periodEnd: string;
  detailsSentAt: string;
  reference: string;
  adminNote: string;
};

const WIDTHS: Record<keyof PaymentExportRow, number> = {
  number: 14,
  createdAt: 14,
  business: 28,
  legalName: 32,
  taxId: 14,
  purpose: 32,
  billingPeriod: 12,
  amount: 12,
  refundedAmount: 14,
  currency: 10,
  status: 16,
  method: 16,
  paidAt: 14,
  periodStart: 16,
  periodEnd: 16,
  detailsSentAt: 20,
  reference: 24,
  adminNote: 40,
};

/** The admin payments as a spreadsheet: the same filters and order as of the list. Dates are days of the platform. */
@Injectable()
export class PaymentsExportService {
  constructor(
    private readonly payments: SubscriptionPaymentService,
    private readonly brands: BrandDirectoryService,
    private readonly locale: LocaleService,
    private readonly exports: ExportService,
  ) {}

  file(
    filter: PaymentFilter,
    sort: PaymentSort,
    lang = DEFAULT_LANG,
  ): Promise<XlsxFile> {
    const labels = this.locale.get(lang).documents.platformPayments;
    const columns = Object.entries(WIDTHS).map(
      ([key, width]): XlsxColumn<PaymentExportRow> => ({
        key: key as keyof PaymentExportRow,
        header: labels.columns[key as keyof PaymentExportRow],
        width,
      }),
    );
    return this.exports.table<PaymentWithMoney, PaymentExportRow>({
      basename: 'payments',
      sheet: labels.sheet,
      timezone: DEFAULT_ADMIN_TIMEZONE,
      columns,
      page: (after, take) =>
        this.payments.exportPage(filter, sort, after, take),
      mapRows: async (items) => {
        const brands = await this.brands.findMany(
          items.map(({ brandId }) => brandId),
        );
        const brandOf = new Map(brands.map((brand) => [brand.id, brand]));
        return items.map((item) =>
          rowOf(item, brandOf.get(item.brandId), labels),
        );
      },
    });
  }
}

function rowOf(
  payment: PaymentWithMoney,
  brand: BrandDirectoryEntry | undefined,
  labels: Labels,
): PaymentExportRow {
  return {
    number: PaymentReference.format(payment.number),
    createdAt: day(payment.createdAt),
    business: brand?.name ?? '',
    legalName: brand?.legalName ?? '',
    taxId: brand?.taxId ?? '',
    purpose: purposeOf(payment, labels),
    billingPeriod: payment.billingPeriod
      ? labels.billingPeriods[payment.billingPeriod]
      : '',
    amount: Number(MoneyUtils.format(payment.amount)),
    refundedAmount: Number(
      MoneyUtils.format(PaymentMoneyCalculator.returned(payment)),
    ),
    currency: payment.currency,
    status: labels.statuses[payment.status],
    method: payment.method ? labels.methods[payment.method] : '',
    paidAt: day(payment.paidAt),
    periodStart: day(payment.periodStart),
    // The end is exclusive: the last day is the one before it.
    periodEnd: day(
      payment.periodEnd && new Date(payment.periodEnd.getTime() - 1),
    ),
    detailsSentAt: day(payment.detailsSentAt),
    reference: payment.reference ?? '',
    adminNote: payment.adminNote ?? '',
  };
}

function purposeOf(
  { purpose, planName, addonKind, addonDialogs, title }: SubscriptionPayment,
  labels: Labels,
): string {
  switch (purpose) {
    case SubscriptionPaymentPurpose.PLAN:
      return labels.plan.replace('{{name}}', planName ?? '');
    case SubscriptionPaymentPurpose.AI_CLIENT_BOOKING:
      return (
        addonKind === AiAddonPaymentKind.UPGRADE ? labels.aiUpgrade : labels.ai
      ).replace('{{dialogs}}', String(addonDialogs ?? 0));
    case SubscriptionPaymentPurpose.OTHER:
      return title ?? '';
  }
}

function day(date: Date | null): string {
  if (!date) return '';
  const [year, month, dayOfMonth] = TimeUtils.zonedDateStr(
    date,
    DEFAULT_ADMIN_TIMEZONE,
  ).split('-');
  return `${dayOfMonth}.${month}.${year}`;
}
