import { Injectable } from '@nestjs/common';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import {
  GroupSeriesExtended,
  GroupSessionCancelled,
  GroupSessionChanged,
} from '../../group-sessions/events/group-session.events.js';
import { BOOKINGS_GROUP_PARTICIPANTS_QUEUE } from '../constants/group-participants-queue.constants.js';
import { GroupSeriesFillService } from '../services/write/group-series-fill.service.js';
import { GroupParticipantsSyncService } from '../services/write/group-participants-sync.service.js';

/**
 * The session was moved, given to another staff member or cancelled: its bookings follow. New
 * sessions of a series get its permanent members.
 */
@Injectable()
@DomainEventSubscriber(BOOKINGS_GROUP_PARTICIPANTS_QUEUE)
export class GroupParticipantsSubscriber {
  constructor(
    private readonly sync: GroupParticipantsSyncService,
    private readonly members: GroupSeriesFillService,
  ) {}

  @OnDomainEvent(GroupSessionChanged, GroupSessionCancelled)
  async onSessionChanged(
    event: DomainEventMessage<{ sessionId: string }>,
  ): Promise<void> {
    await this.sync.syncSession(event.data.sessionId);
  }

  @OnDomainEvent(GroupSeriesExtended)
  async onSeriesExtended(
    event: DomainEventMessage<{ seriesId: string; sessionIds: string[] }>,
  ): Promise<void> {
    await this.members.fill(event.data.seriesId, event.data.sessionIds);
  }
}
