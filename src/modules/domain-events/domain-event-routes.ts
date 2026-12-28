import { MetadataScanner, Reflector } from '@nestjs/core';
import { runAt } from '../../shared/time/action-clock.js';
import {
  DOMAIN_EVENT_SKIPS_HISTORY,
  DOMAIN_EVENT_SUBSCRIBER,
  ON_DOMAIN_EVENT,
} from './constants/domain-events.constants.js';
import { DomainEventHandler } from './interfaces/domain-event-handler.type.js';
import { DomainEventRouteResult } from './interfaces/domain-event-route-result.type.js';
import { DomainEventRoutes } from './interfaces/domain-event-routes.interface.js';
import { DomainEventType } from './interfaces/domain-event-type.interface.js';

const reflector = new Reflector();
const scanner = new MetadataScanner();

/**
 * The queue and handlers of a `@DomainEventSubscriber` instance, read from its decorators; null for
 * any other object or a subscriber without `@OnDomainEvent` methods. The version a subscriber handles
 * is the one of the `DomainEventType` its methods name; two versions of one type in a subscriber fail.
 */
export function domainEventRoutesOf(
  instance: object,
): DomainEventRoutes | null {
  if (typeof instance.constructor !== 'function') return null;
  const queue = reflector.get<string | undefined>(
    DOMAIN_EVENT_SUBSCRIBER,
    instance.constructor,
  );
  if (!queue) return null;
  const handlers = new Map<string, DomainEventHandler[]>();
  const versions = new Map<string, number>();
  const prototype = Object.getPrototypeOf(instance) as object;
  for (const name of scanner.getAllMethodNames(prototype)) {
    const method = (instance as Record<string, unknown>)[name] as (
      ...args: unknown[]
    ) => unknown;
    const types = reflector.get<DomainEventType<unknown>[] | undefined>(
      ON_DOMAIN_EVENT,
      method,
    );
    if (!types) continue;
    const handler: DomainEventHandler = async (message) =>
      method.call(instance, message);
    for (const { type, version } of types) {
      const known = versions.get(type);
      if (known !== undefined && known !== version)
        throw new Error(
          `${instance.constructor.name} handles ${type} in versions ${known} and ${version}: one version per subscriber`,
        );
      versions.set(type, version);
      handlers.set(type, [...(handlers.get(type) ?? []), handler]);
    }
  }
  if (!handlers.size) return null;
  const skipsHistory =
    reflector.get<boolean | undefined>(
      DOMAIN_EVENT_SKIPS_HISTORY,
      instance.constructor,
    ) ?? false;
  return { queue, handlers, versions, skipsHistory };
}

/**
 * Runs every handler of the event's type in order. A type nobody handles any more is skipped; an
 * event of another version than the handlers are written for is not handed to them. An event of a
 * history import is handled on its own clock, or not at all by a subscriber that skips history.
 */
export async function routeDomainEvent(
  routes: DomainEventRoutes,
  message: Parameters<DomainEventHandler>[0],
): Promise<DomainEventRouteResult> {
  const handlers = routes.handlers.get(message.type);
  // A handler removed in a newer version: its old subscription may still deliver.
  if (!handlers) return { outcome: 'unhandled' };
  const expected = routes.versions.get(message.type);
  if (expected !== undefined && expected !== message.version)
    return { outcome: 'version-mismatch', expected };
  if (message.history && routes.skipsHistory) return { outcome: 'handled' };
  const handle = async () => {
    for (const handler of handlers) await handler(message);
  };
  await (message.history
    ? runAt(new Date(message.occurredAt), handle)
    : handle());
  return { outcome: 'handled' };
}
