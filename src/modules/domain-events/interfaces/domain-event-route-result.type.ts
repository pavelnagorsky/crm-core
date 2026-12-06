/**
 * What routing did with an event: ran its handlers, found no handler for its type (a handler removed
 * in a newer version), or refused it because its version is not the one the handlers expect.
 */
export type DomainEventRouteResult =
  | { outcome: 'handled' }
  | { outcome: 'unhandled' }
  | { outcome: 'version-mismatch'; expected: number };
