import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IFrontendConfig } from '../../../config/interfaces/frontend-config.interface.js';
import { CABINET_PAGES } from '../constants/cabinet-pages.js';
import { CabinetPage } from '../enums/cabinet-page.enum.js';
import regularExpressions from '../../../shared/regular-expressions.js';

/**
 * Cabinet pages where a person checks a number of the answer: the paths of crm-frontend
 * `src/shared/router/paths.ts` on the frontend domain.
 */
@Injectable()
export class CabinetLinks {
  private readonly origin: string;

  constructor(config: ConfigService) {
    const domain = config.get<IFrontendConfig>('frontend')?.domain ?? '';
    const base = domain.replace(regularExpressions.trailingSlashes, '');
    this.origin = regularExpressions.urlScheme.test(base)
      ? base
      : `https://${base}`;
  }

  /** A page a person is sent to for what the AI does not do. */
  page(
    page: CabinetPage,
    { brandId, locationId }: { brandId: string; locationId: string },
  ): string {
    const { path, ofBrand } = CABINET_PAGES[page];
    return this.url(
      ofBrand
        ? `/app/brands/${brandId}/${path}`
        : `/app/locations/${locationId}/${path}`,
    );
  }

  /** The location home with the week card. */
  location(locationId: string): string {
    return this.url(`/app/locations/${locationId}`);
  }

  /** The analytics screen; no tab is «Обзор». */
  analytics(locationId: string, tab?: string): string {
    const path = `/app/locations/${locationId}/analytics`;
    return this.url(tab ? `${path}?tab=${tab}` : path);
  }

  /** The calendar; a day opens it there. With «Касса»: money by payment method. */
  calendar(locationId: string, day?: string): string {
    const path = `/app/locations/${locationId}/calendar`;
    return this.url(day ? `${path}?date=${day}` : path);
  }

  bookings(locationId: string): string {
    return this.url(`/app/locations/${locationId}/bookings`);
  }

  booking(locationId: string, bookingId: string): string {
    return this.url(`/app/locations/${locationId}/bookings/${bookingId}`);
  }

  services(locationId: string): string {
    return this.url(`/app/locations/${locationId}/services`);
  }

  staff(locationId: string): string {
    return this.url(`/app/locations/${locationId}/staff`);
  }

  payroll(locationId: string): string {
    return this.url(`/app/locations/${locationId}/payroll`);
  }

  inventory(locationId: string, lowOnly: boolean): string {
    const path = `/app/locations/${locationId}/inventory`;
    return this.url(lowOnly ? `${path}?stock=low` : path);
  }

  reviews(locationId: string, unansweredOnly: boolean): string {
    const path = `/app/locations/${locationId}/reviews`;
    return this.url(unansweredOnly ? `${path}?tab=unanswered` : path);
  }

  clients(brandId: string): string {
    return this.url(`/app/brands/${brandId}/clients`);
  }

  client(brandId: string, clientId: string): string {
    return this.url(`/app/brands/${brandId}/clients/${clientId}`);
  }

  /** «Проверить: <link>»: the last line of an answer. */
  check(url: string): string {
    return `Проверить: ${url}`;
  }

  private url(path: string): string {
    return `${this.origin}${path}`;
  }
}
