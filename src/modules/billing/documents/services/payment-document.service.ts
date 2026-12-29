import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { PaymentDocument, PaymentDocumentKind, Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { DatabaseService } from '../../../../database/database.service.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { LocaleService } from '../../../../shared/i18n/locale.service.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { FileStorageScope } from '../../../files/enums/file-storage-scope.enum.js';
import { SignedFileUrl } from '../../../files/interfaces/signed-file-url.interface.js';
import { PrivateObjectsService } from '../../../files/services/private-objects.service.js';
import { PAYMENT_MONEY_INCLUDE } from '../../constants/payment-money-include.js';
import { PaymentWithMoney } from '../../interfaces/payment-with-money.interface.js';
import { ReceiptClient } from '../clients/receipt.client.js';
import { PaymentDocumentsCalculator } from '../compute/payment-documents.calculator.js';
import {
  RECEIPT_FAILURES,
  RECEIPT_RETRY_DAYS,
} from '../constants/receipt-limits.js';
import { DocumentFile } from '../interfaces/document-file.interface.js';
import { PaymentDocumentRef } from '../interfaces/payment-document-ref.interface.js';
import { undocumentedPaymentsSql } from '../rules/undocumented-payments.sql.js';
import { DocumentContentService } from './document-content.service.js';
import { DocumentPdfService } from './document-pdf.service.js';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const PAGE = 50;

const DOCUMENT_INCLUDE = {
  ...PAYMENT_MONEY_INCLUDE,
  documents: true,
  subscription: {
    select: {
      timezone: true,
      brand: {
        select: {
          name: true,
          legalName: true,
          taxId: true,
          legalAddress: true,
        },
      },
    },
  },
} satisfies Prisma.SubscriptionPaymentInclude;

type DocumentedPayment = Prisma.SubscriptionPaymentGetPayload<{
  include: typeof DOCUMENT_INCLUDE;
}>;

/**
 * Documents of a payment. A file is made once, when somebody opens it or by the job, and never changes: what was
 * printed then stays whatever becomes of the business or of our details.
 */
@Injectable()
export class PaymentDocumentService {
  private readonly logger = new Logger(PaymentDocumentService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly objects: PrivateObjectsService,
    private readonly contents: DocumentContentService,
    private readonly pdf: DocumentPdfService,
    private readonly receipts: ReceiptClient,
    private readonly locale: LocaleService,
  ) {}

  /** A link that lives an hour. */
  async open(
    where: Pick<PaymentWithMoney, 'id'> & { brandId?: string },
    kind: PaymentDocumentKind,
    subjectId: string,
    now = new Date(),
  ): Promise<SignedFileUrl> {
    const payment = await this.db.subscriptionPayment.findUnique({
      where,
      include: DOCUMENT_INCLUDE,
    });
    const ref =
      payment &&
      PaymentDocumentsCalculator.list(payment, now).find(
        (document) =>
          document.kind === kind && document.subjectId === subjectId,
      );
    if (!ref)
      throw new AppException(
        ErrorCode.PAYMENT_DOCUMENT_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    let document: Pick<PaymentDocument, 'storageKey' | 'mimeType'>;
    try {
      document = await this.ensure(payment, ref);
    } catch (error) {
      this.logger.error(`${kind} of payment ${payment.id}: ${String(error)}`);
      throw new AppException(
        ErrorCode.PAYMENT_DOCUMENT_UNAVAILABLE,
        HttpStatus.BAD_GATEWAY,
      );
    }
    const { fileNames } = this.locale.get().documents.paymentDocuments;
    const extension = document.mimeType.startsWith('text/html')
      ? 'html'
      : 'pdf';
    return this.objects.sign(
      document.storageKey,
      `${fileNames[kind]} ${ref.number}.${extension}`,
    );
  }

  /** Files nobody has opened yet: they are kept whether anybody asks for them or not. */
  async storeMissing(now: Date, stopAt: number): Promise<number> {
    let stored = 0;
    let after = '';
    let brokenReceipts = 0;
    while (Date.now() < stopAt) {
      const ids = await this.db.$queryRaw<{ id: string }[]>(
        undocumentedPaymentsSql({
          now,
          settledAt: new Date(now.getTime() - HOUR_MS),
          receiptsSince: receiptsSince(now),
          after,
          take: PAGE,
        }),
      );
      for (const { id } of ids) {
        // Read in its turn: a paper is for good, so it is made of what is true at this moment.
        const payment = await this.db.subscriptionPayment.findUniqueOrThrow({
          where: { id },
          include: DOCUMENT_INCLUDE,
        });
        for (const ref of PaymentDocumentsCalculator.list(payment, now)) {
          if (Date.now() >= stopAt) return stored;
          if (find(payment, ref)) continue;
          const isReceipt = ref.kind === PaymentDocumentKind.RECEIPT;
          if (
            isReceipt &&
            (ref.issuedAt < receiptsSince(now) ||
              brokenReceipts >= RECEIPT_FAILURES)
          )
            continue;
          try {
            await this.ensure(payment, ref);
            stored++;
          } catch (error) {
            // The rest must not wait for a broken one, nor for a payment company that is down.
            if (isReceipt) brokenReceipts++;
            this.logger.error(
              `${ref.kind} of payment ${payment.id} not stored: ${String(error)}`,
            );
          }
        }
      }
      if (ids.length < PAGE) break;
      after = ids.at(-1)!.id;
    }
    return stored;
  }

  private async ensure(
    payment: DocumentedPayment,
    ref: PaymentDocumentRef,
  ): Promise<PaymentDocument> {
    const known = find(payment, ref);
    if (known) return known;
    const { bytes, mimeType, content } = await this.make(payment, ref);
    const storageKey = await this.objects.save(
      {
        buffer: bytes,
        // The storage takes no web pages by their extension: this one is only ever opened by our link.
        originalname: content ? 'document.pdf' : 'receipt.copy',
        mimetype: mimeType,
        size: bytes.length,
      },
      FileStorageScope.BILLING,
      payment.brandId,
    );
    const { kind, subjectId } = ref;
    let isFirst = false;
    try {
      const { count } = await this.db.paymentDocument.createMany({
        data: {
          kind,
          subjectId,
          paymentId: payment.id,
          content: content
            ? (JSON.parse(JSON.stringify(content)) as Prisma.InputJsonObject)
            : undefined,
          storageKey,
          mimeType,
          sha256: createHash('sha256').update(bytes).digest('hex'),
        },
        skipDuplicates: true,
      });
      isFirst = count > 0;
    } finally {
      // Two people have opened it at once: the first file is the document. A failed write leaves no file either.
      if (!isFirst) await this.objects.delete([storageKey]);
    }
    return this.db.paymentDocument.findUniqueOrThrow({
      where: { kind_subjectId: { kind, subjectId } },
    });
  }

  private async make(
    payment: DocumentedPayment,
    ref: PaymentDocumentRef,
  ): Promise<DocumentFile> {
    const { kind, subjectId } = ref;
    if (kind === PaymentDocumentKind.RECEIPT) {
      const { receiptUrl } = payment.transactions.find(
        ({ id }) => id === subjectId,
      )!;
      return { ...(await this.receipts.read(receiptUrl!)), content: null };
    }
    const { brand, timezone } = payment.subscription;
    const content = this.contents.build(ref, kind, payment, brand, timezone);
    return {
      bytes: await this.pdf.render(content),
      mimeType: 'application/pdf',
      content,
    };
  }
}

const find = ({ documents }: DocumentedPayment, ref: PaymentDocumentRef) =>
  documents.find(
    ({ kind, subjectId }) => kind === ref.kind && subjectId === ref.subjectId,
  );

const receiptsSince = (now: Date) =>
  new Date(now.getTime() - RECEIPT_RETRY_DAYS * DAY_MS);
