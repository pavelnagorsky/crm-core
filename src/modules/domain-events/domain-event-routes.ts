import { MetadataScanner, Reflector } from '@nestjs/core';
import {
  DOMAIN_EVENT_SUBSCRIBER,
  ON_DOMAIN_EVENT,
} from './constants/domain-events.constants.js';
import { DomainEventHandler } from './interfaces/domain-event-handler.type.js';
import { DomainEventRoutes } from './interfaces/domain-event-routes.interface.js';
import { DomainEventType } from './interfaces/domain-event-type.interface.js';

const reflector = new Reflector();
const scanner = new MetadataScanner();

/**
 * The queue and handlers of a `@DomainEventSubscriber` instance, read from its decorators; null for
 * any other object or a subscriber without `@OnDomainEvent` methods.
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
    for (const { type } of types)
      handlers.set(type, [...(handlers.get(type) ?? []), handler]);
  }
  return handlers.size ? { queue, handlers } : null;
}

/** Runs every handler of the event's type in order; a type nobody handles any more is skipped. */
export async function routeDomainEvent(
  routes: DomainEventRoutes,
  message: Parameters<DomainEventHandler>[0],
): Promise<void> {
  const handlers = routes.handlers.get(message.type);
  // A handler removed in a newer version: its old subscription may still deliver.
  if (!handlers) return;
  for (const handler of handlers) await handler(message);
}
