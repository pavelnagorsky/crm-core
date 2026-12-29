import { Injectable } from '@nestjs/common';
import {
  PaymentDocumentKind,
  SubscriptionPaymentPurpose,
  TransactionDecision,
} from '@prisma/client';
import { LocaleService } from '../../../../shared/i18n/locale.service.js';
import { DocumentMessages } from '../../../../shared/interfaces/document-messages.interface.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { dayNumbers } from '../../../../shared/time/date-text.js';
import { PaymentMoneyCalculator } from '../../compute/payment-money.calculator.js';
import { PaymentReference } from '../../compute/payment-reference.js';
import { PaymentWithMoney } from '../../interfaces/payment-with-money.interface.js';
import { paymentPurposeText } from '../../rules/payment-purpose.text.js';
import { PaymentDocumentsCalculator } from '../compute/payment-documents.calculator.js';
import { SELLER } from '../constants/seller.js';
import { DocumentContent } from '../interfaces/document-content.interface.js';
import { DocumentRow } from '../interfaces/document-row.interface.js';
import { Payer } from '../interfaces/payer.interface.js';
import { PaymentDocumentRef } from '../interfaces/payment-document-ref.interface.js';
import { PaymentTerm } from '../interfaces/payment-term.interface.js';

type OwnKind = Exclude<PaymentDocumentKind, 'RECEIPT'>;

/** The words of our own documents. */
@Injectable()
export class DocumentContentService {
  constructor(private readonly locale: LocaleService) {}

  build(
    { subjectId, number, issuedAt }: PaymentDocumentRef,
    kind: OwnKind,
    payment: PaymentWithMoney,
    payer: Payer,
    timezone: string,
  ): DocumentContent {
    const { documents } = this.locale.get();
    const texts = documents.paymentDocuments;
    const { labels } = texts;
    const day = (date: Date) => dayNumbers(date, timezone);
    const money = (
      amount: Parameters<typeof MoneyUtils.format>[0],
      currency = payment.currency,
    ) => MoneyUtils.formatCurrency(MoneyUtils.format(amount), currency);
    const purpose = paymentPurposeText(payment, documents.platformPayments);
    const service: DocumentRow = {
      label: labels.service,
      value:
        payment.purpose === SubscriptionPaymentPurpose.OTHER
          ? purpose
          : texts.service.replace('{{purpose}}', () => purpose),
    };
    const subject = (): DocumentRow[] => {
      switch (kind) {
        case PaymentDocumentKind.CONFIRMATION:
          return [
            service,
            ...period(
              payment.periodStart &&
                payment.periodEnd && {
                  startsAt: payment.periodStart,
                  endsAt: payment.periodEnd,
                },
            ),
            { label: labels.amount, value: money(payment.amount) },
            { label: labels.paidAt, value: day(payment.paidAt!) },
            ...this.method(payment, documents),
          ];
        case PaymentDocumentKind.ACT:
          return [
            service,
            ...period(PaymentDocumentsCalculator.term(payment)),
            {
              label: labels.amount,
              value: money(
                payment.amount.minus(PaymentMoneyCalculator.returned(payment)),
              ),
            },
          ];
        case PaymentDocumentKind.REFUND: {
          const { amount, currency, finishedAt, reference } =
            payment.refunds.find(({ id }) => id === subjectId)!;
          return [
            {
              label: labels.payment,
              value: PaymentReference.format(payment.number),
            },
            service,
            { label: labels.refunded, value: money(amount, currency) },
            { label: labels.refundedAt, value: day(finishedAt!) },
            ...optional(labels.reference, reference),
          ];
        }
      }
    };
    const period = (term: PaymentTerm | null): DocumentRow[] =>
      term
        ? [
            {
              label: labels.period,
              // The end is exclusive: the last day is the one before it.
              value: `${day(term.startsAt)} - ${day(new Date(term.endsAt.getTime() - 1))}`,
            },
          ]
        : [];
    return {
      title: texts.titles[kind]
        .replace('{{number}}', number)
        .replace('{{date}}', day(issuedAt)),
      groups: [
        [
          { label: labels.seller, value: SELLER.name },
          { label: labels.taxId, value: SELLER.taxId },
          { label: labels.address, value: SELLER.address },
        ],
        [
          { label: labels.payer, value: payer.legalName ?? payer.name },
          ...optional(labels.taxId, payer.taxId),
          ...optional(labels.address, payer.legalAddress),
        ],
        subject(),
      ],
      note: [
        texts.notes[kind],
        ...(kind === PaymentDocumentKind.REFUND &&
        isActCorrected(payment, issuedAt)
          ? [texts.actCorrected]
          : []),
        ...(kind === PaymentDocumentKind.ACT ? [] : [texts.electronic]),
      ].join(' '),
    };
  }

  private method(
    { transactions, method, reference }: PaymentWithMoney,
    { paymentDocuments, platformPayments }: DocumentMessages,
  ): DocumentRow[] {
    const { labels, card } = paymentDocuments;
    const paid = transactions.find(
      ({ decision }) => decision === TransactionDecision.APPLIED,
    );
    const value = paid?.cardLast4
      ? card
          .replace('{{brand}} ', paid.cardBrand ? `${paid.cardBrand} ` : '')
          .replace('{{last4}}', paid.cardLast4)
      : method && platformPayments.methods[method];
    return [
      ...optional(labels.method, value),
      ...optional(labels.reference, reference),
    ];
  }
}

/** What the refund took away is still in an act that was made before it. */
const isActCorrected = (
  { documents }: PaymentWithMoney,
  refundedAt: Date,
): boolean =>
  documents.some(
    ({ kind, createdAt }) =>
      kind === PaymentDocumentKind.ACT && createdAt < refundedAt,
  );

const optional = (label: string, value: string | null): DocumentRow[] =>
  value ? [{ label, value }] : [];
