import { Inject, Injectable } from '@nestjs/common';
import { isWholePhone } from '../../../../shared/phone/phone-search-patterns.js';
import type { SlidingWindowStore } from '../../../../shared/rate-limit/interfaces/sliding-window-store.interface.js';
import { SLIDING_WINDOW_STORE } from '../../../../shared/rate-limit/sliding-window-store.token.js';
import { TokenPayloadDto } from '../../../auth/dto/token-payload.dto.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { WHOLE_PHONES_PER_DAY } from '../constants/client-finder.constants.js';
import { ClientPhoneReach } from '../interfaces/client-phone-reach.interface.js';
import { clientPhoneReach } from '../rules/client-phone-reach.rules.js';

const DAY_MS = 24 * 60 * 60_000;

/** Whose phone numbers a person sees where messages stay for long: in the chat of the team bot. */
@Injectable()
export class ClientPhoneAccessService {
  constructor(
    private readonly staff: StaffService,
    @Inject(SLIDING_WINDOW_STORE) private readonly store: SlidingWindowStore,
  ) {}

  async reach(
    token: TokenPayloadDto,
    brandId: string,
  ): Promise<ClientPhoneReach> {
    return clientPhoneReach(
      token,
      brandId,
      await this.staff.accessProfilesForUser(token.sub),
    );
  }

  /**
   * False: the person has tried too many whole numbers today. Names, the last four digits and people who run all
   * bookings of a location are not counted: they enter numbers of callers all day long.
   */
  async mayTry(
    userId: string,
    query: string,
    reach: ClientPhoneReach,
  ): Promise<boolean> {
    if (!isWholePhone(query) || reach.all || reach.locationIds.length)
      return true;
    return this.store.tryAcquire(
      `client-whole-phone:${userId}`,
      WHOLE_PHONES_PER_DAY,
      DAY_MS,
    );
  }
}
