import { Injectable } from '@nestjs/common';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { LOYALTY_BONUSES_EVENTS_QUEUE } from '../constants/loyalty-bonuses.constants.js';
import { BonusProgramUpdated } from '../events/bonus.events.js';
import { BonusLevelRecountService } from '../services/bonus-level-recount.service.js';

/**
 * Every event the bonuses react to (docs/loyalty-stage2-api.md, section 16). Step 1 handles the
 * program save; visit, order and payment events (purchase sync) join this queue in step 2.
 */
@Injectable()
@DomainEventSubscriber(LOYALTY_BONUSES_EVENTS_QUEUE)
export class BonusEventsSubscriber {
  constructor(private readonly recount: BonusLevelRecountService) {}

  /** A switch-on, new thresholds or a new «Учитывать покупки с» raise clients by their sum. */
  @OnDomainEvent(BonusProgramUpdated)
  async onProgramUpdated(
    event: DomainEventMessage<{
      enabledChanged: boolean;
      levelsChanged: boolean;
      notifyLevelUp: boolean;
    }>,
  ): Promise<void> {
    if (!event.brandId) return;
    if (!event.data.enabledChanged && !event.data.levelsChanged) return;
    await this.recount.recount({
      brandId: event.brandId,
      notify: event.data.notifyLevelUp,
      actor: event.actor,
      now: new Date(),
    });
  }
}
