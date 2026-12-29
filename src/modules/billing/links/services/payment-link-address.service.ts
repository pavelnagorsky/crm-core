import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PaymentLink } from '@prisma/client';
import { createHash, createHmac } from 'node:crypto';
import { BillingLinkService } from '../../mail/services/billing-link.service.js';

/** The secret of a link is counted from its id, so it can be shown again and is not kept anywhere. */
@Injectable()
export class PaymentLinkAddressService {
  private readonly key: Buffer;

  constructor(
    config: ConfigService,
    private readonly links: BillingLinkService,
  ) {
    this.key = createHmac(
      'sha256',
      config.getOrThrow<string>('jwt.emailTokenSecret'),
    )
      .update('payment-link-token:v1')
      .digest();
  }

  url({ id }: Pick<PaymentLink, 'id'>): string {
    return this.links.payPage(this.token(id));
  }

  /** For a link that is being made. */
  hashOf(id: string): string {
    return this.hash(this.token(id));
  }

  hash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private token(id: string): string {
    return createHmac('sha256', this.key).update(id).digest('hex');
  }
}
