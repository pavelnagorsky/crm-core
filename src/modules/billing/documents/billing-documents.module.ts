import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { I18nModule } from '../../../shared/i18n/i18n.module.js';
import { FilesModule } from '../../files/files.module.js';
import { ReceiptClient } from './clients/receipt.client.js';
import { DocumentContentService } from './services/document-content.service.js';
import { DocumentPdfService } from './services/document-pdf.service.js';
import { PaymentDocumentService } from './services/payment-document.service.js';

/** Documents of the payments to Klendo: confirmations, acts, refunds and copies of receipts. */
@Module({
  imports: [FilesModule, HttpModule, I18nModule],
  providers: [
    PaymentDocumentService,
    DocumentContentService,
    DocumentPdfService,
    ReceiptClient,
  ],
  exports: [PaymentDocumentService],
})
export class BillingDocumentsModule {}
