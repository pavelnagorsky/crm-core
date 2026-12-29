import {
  PaymentDocumentKind,
  PaymentSource,
  Prisma,
  SubscriptionPaymentMethod,
  SubscriptionPaymentPurpose,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { LocaleService } from '../../../../shared/i18n/locale.service.js';
import { PaymentWithMoney } from '../../interfaces/payment-with-money.interface.js';
import { PaymentDocumentsCalculator } from '../compute/payment-documents.calculator.js';
import { DocumentContentService } from './document-content.service.js';
import { DocumentPdfService } from './document-pdf.service.js';

const START = new Date('2027-01-09T21:00:00Z');
const END = new Date('2027-02-09T21:00:00Z');
const PAYMENT = {
  id: 'pay-1',
  number: 123,
  status: SubscriptionPaymentStatus.PAID,
  source: PaymentSource.ONLINE,
  purpose: SubscriptionPaymentPurpose.PLAN,
  planName: 'Мастер $&',
  amount: new Prisma.Decimal(45),
  currency: 'BYN',
  paidAt: new Date('2027-01-05T22:30:00Z'),
  method: SubscriptionPaymentMethod.CARD,
  reference: null,
  periodStart: START,
  periodEnd: END,
  refunds: [
    {
      id: 'refund-1',
      state: 'SUCCEEDED',
      reason: 'REMAINDER',
      amount: new Prisma.Decimal('20.5'),
      finishedAt: new Date('2027-01-20T10:00:00Z'),
      reference: '77',
      transactionId: 't-1',
      refundTransactionId: null,
    },
  ],
  transactions: [
    {
      id: 't-1',
      kind: 'PAYMENT',
      decision: 'APPLIED',
      cardBrand: 'Visa',
      cardLast4: '4242',
      receiptUrl: null,
    },
  ],
  periods: [{ startsAt: START, endsAt: END }],
  addonPeriods: [],
  documents: [],
} as unknown as PaymentWithMoney;
const PAYER = {
  name: 'Локон',
  legalName: 'ИП Иванов И. И.',
  taxId: '191234567',
  legalAddress: null,
};

const locale = new LocaleService();
locale.onModuleInit();
const service = new DocumentContentService(locale);
type OwnKind = Exclude<PaymentDocumentKind, 'RECEIPT'>;

const build = (kind: OwnKind, payer = PAYER, payment = PAYMENT) =>
  service.build(
    PaymentDocumentsCalculator.list(payment, END).find(
      (ref) => ref.kind === kind,
    )!,
    kind,
    payment,
    payer,
    'Europe/Minsk',
  );
const subjectOf = (kind: OwnKind) =>
  build(kind).groups[2].map(({ label, value }) => `${label}: ${value}`);

describe('DocumentContentService', () => {
  it('the confirmation: days of the business, the last day is not the end', () => {
    expect(build('CONFIRMATION').title).toBe(
      'Подтверждение оплаты № KL-000123 от 06.01.2027',
    );
    expect(subjectOf('CONFIRMATION')).toEqual([
      'Услуга: Доступ к сервису Klendo. Тариф «Мастер $&»',
      'Период: 10.01.2027 - 09.02.2027',
      expect.stringMatching(/^Сумма: 45,00\sBYN$/),
      'Дата оплаты: 06.01.2027',
      'Способ оплаты: Карта Visa •••• 4242',
    ]);
  });

  it('the act: what is left of the money', () => {
    expect(subjectOf('ACT')).toEqual([
      'Услуга: Доступ к сервису Klendo. Тариф «Мастер $&»',
      'Период: 10.01.2027 - 09.02.2027',
      expect.stringMatching(/^Сумма: 24,50\sBYN$/),
    ]);
  });

  it('the refund', () => {
    expect(build('REFUND').title).toBe(
      'Возврат денег № KL-000123-В1 от 20.01.2027',
    );
    expect(subjectOf('REFUND')).toEqual([
      'Платёж: KL-000123',
      'Услуга: Доступ к сервису Klendo. Тариф «Мастер $&»',
      expect.stringMatching(/^Вернули: 20,50\sBYN$/),
      'Дата возврата: 20.01.2027',
      'Номер операции: 77',
    ]);
  });

  it('the refund tells about the act only when it was made before', () => {
    const noteWith = (createdAt?: string) =>
      build('REFUND', PAYER, {
        ...PAYMENT,
        documents: createdAt
          ? [{ kind: 'ACT', createdAt: new Date(createdAt) }]
          : [],
      }).note;
    expect(noteWith()).not.toContain('акта');
    expect(noteWith('2027-01-19T10:00:00Z')).toContain('Сумма акта');
    expect(noteWith('2027-01-21T10:00:00Z')).not.toContain('акта');
  });

  it('the payer: the legal name when there is one, no empty rows', () => {
    const labels = (payer: typeof PAYER) =>
      build('CONFIRMATION', payer).groups[1].map(({ value }) => value);
    expect(labels(PAYER)).toEqual(['ИП Иванов И. И.', '191234567']);
    expect(labels({ ...PAYER, legalName: null, taxId: null } as never)).toEqual(
      ['Локон'],
    );
  });

  it('is one page of a real PDF', async () => {
    const bytes = await new DocumentPdfService().render(build('CONFIRMATION'));
    const file = bytes.toString('latin1');
    expect(file.startsWith('%PDF-')).toBe(true);
    expect(file.match(/\/Type \/Page\b/g)).toHaveLength(1);
  });
});
