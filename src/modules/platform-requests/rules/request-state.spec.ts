import { PlatformRequestEventKind as Kind } from '@prisma/client';
import { expectOrderIndependent } from '../../domain-events/testing/expect-order-independent.js';
import { stateByStatus, stateFromEvents } from './request-state.js';

const at = (minute: number) => new Date(Date.UTC(2026, 11, 27, 10, minute));
const event = (kind: Kind, minute: number) => ({
  kind,
  at: at(minute),
  eventKey: `7:${minute}`,
});
const created = at(0);
const now = at(30);

describe('state of a request', () => {
  it('counts the wait of a new request from the day it came', () => {
    expect(
      stateByStatus(
        'NEW',
        {
          status: 'SPAM',
          waitingSince: null,
          resolvedAt: null,
          createdAt: created,
        },
        now,
      ),
    ).toEqual({ status: 'NEW', waitingSince: created, resolvedAt: null });
  });

  it('keeps the wait when a request is taken to work', () => {
    expect(
      stateByStatus(
        'IN_PROGRESS',
        {
          status: 'NEW',
          waitingSince: created,
          resolvedAt: null,
          createdAt: created,
        },
        now,
      ),
    ).toEqual({
      status: 'IN_PROGRESS',
      waitingSince: created,
      resolvedAt: null,
    });
  });

  it('starts the wait again when a closed request is reopened', () => {
    expect(
      stateByStatus(
        'IN_PROGRESS',
        {
          status: 'RESOLVED',
          waitingSince: null,
          resolvedAt: at(5),
          createdAt: created,
        },
        now,
      ),
    ).toEqual({ status: 'IN_PROGRESS', waitingSince: now, resolvedAt: null });
  });

  it('keeps the first moment of the resolution', () => {
    expect(
      stateByStatus(
        'RESOLVED',
        {
          status: 'RESOLVED',
          waitingSince: null,
          resolvedAt: at(5),
          createdAt: created,
        },
        now,
      ).resolvedAt,
    ).toEqual(at(5));
  });

  it.each(['WAITING', 'SPAM'] as const)(
    'nobody waits for us in %s',
    (status) => {
      expect(
        stateByStatus(
          status,
          {
            status: 'NEW',
            waitingSince: created,
            resolvedAt: null,
            createdAt: created,
          },
          now,
        ),
      ).toEqual({ status, waitingSince: null, resolvedAt: null });
    },
  );
});

describe('state of a Telegram talk', () => {
  it('is new until the first answer', () => {
    expect(
      stateFromEvents([
        event(Kind.CLIENT_WROTE, 1),
        event(Kind.CLIENT_WROTE, 2),
      ]),
    ).toEqual({ status: 'NEW', waitingSince: at(1), resolvedAt: null });
  });

  it('waits for the client after the answer and for us after the next message', () => {
    const talk = [event(Kind.CLIENT_WROTE, 1), event(Kind.ANSWERED, 2)];
    expect(stateFromEvents(talk).status).toBe('WAITING');
    expect(
      stateFromEvents([
        ...talk,
        event(Kind.CLIENT_WROTE, 3),
        event(Kind.CLIENT_WROTE, 4),
      ]),
    ).toEqual({ status: 'IN_PROGRESS', waitingSince: at(3), resolvedAt: null });
  });

  it('is waiting when the team wrote first', () => {
    expect(stateFromEvents([event(Kind.ANSWERED, 1)]).status).toBe('WAITING');
  });

  it('does not depend on the order the events came in', async () => {
    let known = new Map<string, ReturnType<typeof event>>();
    await expectOrderIndependent({
      events: [
        event(Kind.CLIENT_WROTE, 1),
        event(Kind.ANSWERED, 2),
        event(Kind.CLOSED, 3),
        event(Kind.REOPENED, 4),
        event(Kind.CLOSED, 5),
      ],
      arrange: async () => {
        known = new Map();
      },
      deliver: async (item) => {
        known.set(item.eventKey, item);
      },
      read: async () => stateFromEvents([...known.values()]),
    });
    expect(stateFromEvents([...known.values()])).toEqual({
      status: 'RESOLVED',
      waitingSince: null,
      resolvedAt: at(5),
    });
  });
});
