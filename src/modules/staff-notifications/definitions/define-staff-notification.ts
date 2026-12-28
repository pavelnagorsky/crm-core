import { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { StaffCoalescedNotificationDefinition } from '../interfaces/staff-coalesced-notification-definition.interface.js';
import { StaffCoalescedNotificationInput } from '../interfaces/staff-coalesced-notification-input.interface.js';
import { StaffInstantNotificationDefinition } from '../interfaces/staff-instant-notification-definition.interface.js';
import { StaffNotificationEventOf } from '../interfaces/staff-notification-event-of.type.js';
import { StaffNotificationInput } from '../interfaces/staff-notification-input.interface.js';
import { StaffNotificationPlace } from '../interfaces/staff-notification-place.interface.js';
import { sameForStaff } from '../rules/staff-notice-coalesce.rules.js';

/**
 * A staff notification: which events make it, who gets it, what it says, where a click leads and
 * the email. The generic handler (`StaffNotificationsNotifier`) does the rest.
 */
export function defineStaffNotification<
  const TOn extends readonly DomainEventType<unknown>[],
  TSource extends StaffNotificationPlace,
>(
  input: StaffNotificationInput<TOn, TSource>,
): StaffInstantNotificationDefinition;
export function defineStaffNotification<
  const TOn extends readonly DomainEventType<unknown>[],
>(
  input: StaffCoalescedNotificationInput<TOn>,
): StaffCoalescedNotificationDefinition;
export function defineStaffNotification<
  const TOn extends readonly DomainEventType<unknown>[],
  TSource extends StaffNotificationPlace,
>(
  input:
    StaffNotificationInput<TOn, TSource> | StaffCoalescedNotificationInput<TOn>,
): StaffInstantNotificationDefinition | StaffCoalescedNotificationDefinition {
  const types = new Set(input.on.map((type) => type.type));
  // `on` matched, so the message carries the data of one of the listed types.
  const typed = (event: DomainEventMessage) =>
    event as StaffNotificationEventOf<TOn>;
  const applies = (event: DomainEventMessage) =>
    types.has(event.type) && (input.when?.(typed(event)) ?? true);
  if (input.coalesce)
    return Object.freeze({
      name: input.name,
      on: input.on,
      scope: 'location',
      byClient: false,
      notifyActor: false,
      coalesce: true,
      reach: {
        own: true,
        toAll: false,
        byAccess: null,
        ownersWhenNobody: false,
        named: null,
      },
      outcomes: input.outcomes,
      applies,
      async change(event, reader) {
        const booking = await reader.booking(input.bookingId(typed(event)));
        if (!booking) return null;
        const before = input.before(typed(event), booking);
        if (before && sameForStaff(before, booking)) return null;
        return { booking, before };
      },
    } satisfies StaffCoalescedNotificationDefinition);
  const { audience } = input;
  return Object.freeze({
    name: input.name,
    on: input.on,
    scope: input.scope ?? 'location',
    byClient: input.byClient ?? false,
    notifyActor: input.notifyActor ?? false,
    coalesce: false,
    reach: {
      own: !!audience.own,
      toAll: !!audience.toAll,
      byAccess: audience.byAccess ?? null,
      ownersWhenNobody: !!audience.ownersWhenNobody,
      named: audience.named?.offer ?? null,
    },
    spec: { kind: input.kind, topic: input.topic, email: input.email },
    applies,
    async compose(event, reader) {
      const message = typed(event);
      const source = await input.source(message, reader);
      if (!source) return null;
      return {
        locationId: source.locationId,
        bookingId: source.bookingId,
        reviewId: source.reviewId,
        ownUserIds: audience.own?.(source, message) ?? [],
        namedUserIds: audience.named?.userIds(source, message) ?? [],
        content(viewer) {
          const data = input.data(source, message, viewer);
          return data && { data, link: input.link(source, message, viewer) };
        },
      };
    },
  } satisfies StaffInstantNotificationDefinition);
}
