import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service.js';
import { TrafficTouch } from '../../booking-traffic/interfaces/traffic-touch.interface.js';
import { BookingTrafficService } from '../../booking-traffic/services/booking-traffic.service.js';
import { SIGN_UP_SOURCE_WINDOW_MS } from '../constants/sign-up-source.constants.js';

/** Where a new user came from: the first visit to the site, classified like the visits of booking pages. */
@Injectable()
export class SignUpSourceService {
  constructor(
    private readonly db: DatabaseService,
    private readonly traffic: BookingTrafficService,
  ) {}

  /** Written once, for a fresh account; any other call changes nothing. */
  async save(
    userId: string,
    touch: TrafficTouch,
    now = new Date(),
  ): Promise<void> {
    const { source, detail, touch: marks } = this.traffic.classify(touch);
    await this.db.user.updateMany({
      where: {
        id: userId,
        signUpSource: null,
        createdAt: { gte: new Date(now.getTime() - SIGN_UP_SOURCE_WINDOW_MS) },
      },
      data: {
        signUpSource: source,
        signUpSourceDetail: detail,
        signUpCampaign: marks?.utmCampaign ?? null,
      },
    });
  }
}
