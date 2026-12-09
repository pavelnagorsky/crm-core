import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { subDays } from 'date-fns';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { LocationService } from '../../location/services/location.service.js';
import { ClientActivityService } from '../services/client-activity.service.js';

/**
 * Nightly reconciliation of the client activity read model, for what no event reports: a next
 * booking whose time has come, and locations deleted or restored over the last day (their visits
 * leave or come back to the counts). A lost event heals here too for these clients.
 */
@Injectable()
export class ClientActivityReconcileCron {
  private readonly logger = new Logger(ClientActivityReconcileCron.name);

  constructor(
    private readonly activity: ClientActivityService,
    private readonly locations: LocationService,
  ) {}

  @ExclusiveCron(CronExpression.EVERY_DAY_AT_3AM)
  async run(now = new Date()): Promise<void> {
    const passed = await this.activity.syncInBatches(
      await this.activity.passedNextBookingClientIds(now),
      now,
    );
    let brandClients = 0;
    const brandIds = await this.locations.brandIdsWithLocationsChangedSince(
      subDays(now, 1),
    );
    for (const brandId of brandIds)
      brandClients += await this.activity.syncBrand(brandId, now);
    this.logger.log(
      `client activity reconciled: passedNextBooking=${passed} brands=${brandIds.length} brandClients=${brandClients}`,
    );
  }
}
