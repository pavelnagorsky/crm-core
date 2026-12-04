import { StaffNotificationKind, StaffNotificationTopic } from '@prisma/client';
import { StaffNotificationAccess } from '../../access/interfaces/staff-notification-access.interface.js';
import { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { STAFF_NOTIFICATION_TOPICS } from '../constants/staff-notification-topics.constants.js';
import { STAFF_NOTIFICATION_DEFINITIONS } from '../definitions/staff-notification.definitions.js';
import { StaffNotificationDefinition } from '../interfaces/staff-notification-definition.type.js';
import { StaffNotificationKindSpec } from '../interfaces/staff-notification-kind-spec.interface.js';
import { StaffNotificationReach } from '../interfaces/staff-notification-reach.interface.js';

type Definitions = readonly StaffNotificationDefinition[];

/** Definitions the event makes notifications of. */
export function definitionsForEvent(
  event: DomainEventMessage,
  definitions: Definitions = STAFF_NOTIFICATION_DEFINITIONS,
): StaffNotificationDefinition[] {
  return definitions.filter((definition) => definition.applies(event));
}

/** Every event type some definition reacts to, once each. */
export function staffNotificationEventTypes(
  definitions: Definitions = STAFF_NOTIFICATION_DEFINITIONS,
): DomainEventType<unknown>[] {
  const types = new Map<string, DomainEventType<unknown>>();
  for (const definition of definitions)
    for (const type of definition.on) types.set(type.type, type);
  return [...types.values()];
}

/**
 * The definition and kind of a row being delivered: rows made at once by the kind, folded rows by
 * the kind their changes added up to.
 */
export function deliverySpec(
  coalesce: boolean,
  kind: StaffNotificationKind,
  definitions: Definitions = STAFF_NOTIFICATION_DEFINITIONS,
): {
  definition: StaffNotificationDefinition;
  spec: StaffNotificationKindSpec;
} | null {
  for (const definition of definitions) {
    if (definition.coalesce !== coalesce) continue;
    const spec = kindSpecs(definition).find((item) => item.kind === kind);
    if (spec) return { definition, spec };
  }
  return null;
}

/**
 * Checked at start: a delivered row finds its definition by `coalesce` and kind, so a kind is made
 * at once by one definition only; folded rows of a booking are one stream. Brand rows have no
 * email: an email names the location.
 */
export function assertStaffNotificationDefinitions(
  definitions: Definitions = STAFF_NOTIFICATION_DEFINITIONS,
): void {
  const instantKinds = new Set<StaffNotificationKind>();
  let coalesced = 0;
  for (const definition of definitions) {
    if (definition.coalesce) {
      coalesced++;
      continue;
    }
    if (instantKinds.has(definition.spec.kind))
      throw new Error(
        `Staff notification ${definition.name}: kind ${definition.spec.kind} is made by another definition`,
      );
    instantKinds.add(definition.spec.kind);
    if (definition.scope === 'brand' && definition.spec.email)
      throw new Error(
        `Staff notification ${definition.name}: brand notifications have no email`,
      );
  }
  if (coalesced > 1)
    throw new Error('Only one staff notification may fold booking changes');
}

/**
 * The person can get it with some scope: their access passes, it goes to bookings they can see,
 * or they could be named in it.
 */
export function reachable(
  reach: StaffNotificationReach,
  access: StaffNotificationAccess,
): boolean {
  return bookingReach(reach, access) || (reach.named?.(access) ?? false);
}

/**
 * The person's access still lets them get a row made for them at delivery: their access passes,
 * they still see bookings, or they were named (any access where the row is shown).
 */
export function mayReceive(
  reach: StaffNotificationReach,
  access: StaffNotificationAccess,
): boolean {
  return bookingReach(reach, access) || !!reach.named;
}

function bookingReach(
  reach: StaffNotificationReach,
  access: StaffNotificationAccess,
): boolean {
  return (
    (reach.byAccess?.(access) ?? false) ||
    (reach.own && access.bookings !== null) ||
    (reach.toAll && access.bookings === 'ALL')
  );
}

/** Topics of the whole brand: «Мои» saves them to every location of the brand. */
export function brandTopics(
  definitions: Definitions = STAFF_NOTIFICATION_DEFINITIONS,
): Set<StaffNotificationTopic> {
  return new Set(
    definitions.flatMap((definition) =>
      definition.scope === 'brand'
        ? kindSpecs(definition).map((spec) => spec.topic)
        : [],
    ),
  );
}

/**
 * Topics the settings offer the person, in the order of `StaffNotificationTopic`; `email` - some
 * notification of the topic has an email.
 */
export function availableTopics(
  access: StaffNotificationAccess,
  definitions: Definitions = STAFF_NOTIFICATION_DEFINITIONS,
): { topic: StaffNotificationTopic; email: boolean }[] {
  const email = new Map<StaffNotificationTopic, boolean>();
  for (const definition of definitions) {
    if (!reachable(definition.reach, access)) continue;
    for (const spec of kindSpecs(definition))
      email.set(spec.topic, (email.get(spec.topic) ?? false) || !!spec.email);
  }
  return STAFF_NOTIFICATION_TOPICS.filter((topic) => email.has(topic)).map(
    (topic) => ({ topic, email: email.get(topic)! }),
  );
}

function kindSpecs(
  definition: StaffNotificationDefinition,
): readonly StaffNotificationKindSpec[] {
  return definition.coalesce ? definition.outcomes : [definition.spec];
}
