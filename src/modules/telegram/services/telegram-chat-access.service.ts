import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { hasGlobalPermission } from '../../access/utils/has-global-permission.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { BillingFacade } from '../../billing/billing.facade.js';
import { brandClosed } from '../utils/brand-closed.js';
import { TelegramCardsService } from './telegram-cards.service.js';

/** The chat of a person who asks for cards of a business now. */
@Injectable()
export class TelegramChatAccess {
  constructor(
    private readonly cards: TelegramCardsService,
    private readonly billing: BillingFacade,
  ) {}

  /** The id of the link. 409 for a closed business, not for an administrator of Klendo; 404 without a live link. */
  async linkId(
    token: TokenPayloadDto,
    brandId: string,
    now: Date,
  ): Promise<string> {
    await this.assertOpen(token, brandId, now);
    const link = (await this.cards.liveLinks([token.sub])).get(token.sub);
    if (!link)
      throw new AppException(
        ErrorCode.TELEGRAM_NOT_CONNECTED,
        HttpStatus.NOT_FOUND,
      );
    return link.linkId;
  }

  async assertOpen(
    { permissions }: TokenPayloadDto,
    brandId: string,
    now: Date,
  ): Promise<void> {
    if (
      !hasGlobalPermission(permissions) &&
      (await this.billing.isBrandBlocked(brandId, now))
    )
      throw brandClosed(brandId);
  }
}
