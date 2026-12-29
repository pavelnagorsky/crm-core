import { Injectable } from '@nestjs/common';
import { ExclusiveCron } from '../../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { PaymentDocumentService } from '../../documents/services/payment-document.service.js';

const RUN_MS = 10 * 60_000;

/** Makes the documents nobody has opened: they are kept whether anybody asks for them or not. */
@Injectable()
export class PaymentDocumentsCron {
  constructor(private readonly documents: PaymentDocumentService) {}

  @ExclusiveCron('0 7 * * * *')
  storeMissing(now = new Date()): Promise<number> {
    return this.documents.storeMissing(now, Date.now() + RUN_MS);
  }
}
