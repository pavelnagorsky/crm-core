import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IFrontendConfig } from '../../../config/interfaces/frontend-config.interface.js';
import { SUPPORT_BOT_URL } from '../constants/telegram.constants.js';

/** Pages of the cabinet the bot opens: paths of crm-frontend `src/shared/router/paths.ts` on the frontend domain. */
@Injectable()
export class TelegramCabinetLinks {
  private readonly domain: string;

  constructor(config: ConfigService) {
    this.domain = config.get<IFrontendConfig>('frontend')!.domain;
  }

  cabinet(): string {
    return this.url('/app');
  }

  /** «Мои уведомления»; they belong to a location, a person without one gets the cabinet. */
  notifications(locationId: string | undefined): string {
    return locationId
      ? this.url(`/app/locations/${locationId}/notifications?tab=mine`)
      : this.cabinet();
  }

  /** Without a query: the bot adds the day. */
  calendar(locationId: string): string {
    return this.url(`/app/locations/${locationId}/calendar`);
  }

  billing(brandId: string): string {
    return this.url(`/app/brands/${brandId}/billing`);
  }

  client(brandId: string, clientId: string): string {
    return this.url(`/app/brands/${brandId}/clients/${clientId}`);
  }

  unansweredReviews(locationId: string): string {
    return this.url(`/app/locations/${locationId}/reviews?tab=unanswered`);
  }

  lowStock(locationId: string): string {
    return this.url(`/app/locations/${locationId}/inventory?stock=low`);
  }

  clientBot(brandId: string): string {
    return this.url(`/app/brands/${brandId}/client-bot`);
  }

  clientDialog(locationId: string, chatId: string): string {
    return this.url(
      `/app/locations/${locationId}/client-dialogs?chat=${chatId}`,
    );
  }

  /** The support bot of Klendo: the person is in Telegram already. */
  support(): string {
    return SUPPORT_BOT_URL;
  }

  /** The business in the admin panel of Klendo. */
  adminSubscription(brandId: string): string {
    return this.url(`/admin/businesses/${brandId}?tab=subscription`);
  }

  private url(path: string): string {
    return new URL(path, this.domain).toString();
  }
}
