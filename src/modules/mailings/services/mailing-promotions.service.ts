import { Injectable } from '@nestjs/common';
import { PromotionPublicService } from '../../pricing/services/promotion-public.service.js';
import { MailingPromotionOption } from '../../pricing/interfaces/mailing-promotion-option.interface.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { MailingLocation } from '../interfaces/mailing-location.interface.js';

/** Live public promotions mailing links can carry, by location (docs/mailings-plan.md, section 13.1). */
@Injectable()
export class MailingPromotionsService {
  constructor(private readonly promotions: PromotionPublicService) {}

  /** Live promotions of the locations, each in the order of its location. */
  async options(
    locations: readonly Pick<MailingLocation, 'id' | 'timezone'>[],
    now: Date,
  ): Promise<MailingPromotionOption[]> {
    const lists = await Promise.all(
      locations.map((location) =>
        this.promotions.listForMailings(location.id, TimeUtils.zonedDateStr(now, location.timezone)),
      ),
    );
    return lists.flat();
  }

  /** Names of the chosen promotions, ended ones included, by promotion id. */
  async names(choices: readonly { locationId: string; priceRuleId: string }[]): Promise<Map<string, string>> {
    const byLocation = new Map<string, string[]>();
    for (const choice of choices)
      byLocation.set(choice.locationId, [...(byLocation.get(choice.locationId) ?? []), choice.priceRuleId]);
    const maps = await Promise.all(
      [...byLocation].map(([locationId, ids]) => this.promotions.promotionNames(locationId, ids)),
    );
    return new Map(maps.flatMap((map) => [...map]));
  }
}
