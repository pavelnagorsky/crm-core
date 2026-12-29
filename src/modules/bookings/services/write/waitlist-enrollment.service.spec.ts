import { HttpStatus } from '@nestjs/common';
import { GroupSessionStatus, GroupWaitlistStatus } from '@prisma/client';
import { testDb } from '../../../../shared/database/transactions/testing/test-database.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { WaitlistEnrollmentService } from './waitlist-enrollment.service.js';
import { GroupWaitlistFacade } from '../../../group-sessions/group-waitlist.facade.js';

const session = {
  id: 'gs1',
  locationId: 'l1',
  status: GroupSessionStatus.SCHEDULED,
  startAt: new Date(Date.now() + 86_400_000),
};
const entry = (id: string, seats = 1) => ({ id, seats, sessionId: 'gs1' });

function setup(line: { id: string; seats: number }[], free: number) {
  const waiting = [...line];
  const commands = {
    createFromWaitlist: vi.fn(
      async ({ entry: guest }: { entry: { id: string } }) => {
        waiting.splice(
          waiting.findIndex(({ id }) => id === guest.id),
          1,
        );
        free--;
        return { id: `booking-${guest.id}` };
      },
    ),
  };
  const facade = new GroupWaitlistFacade(testDb(), {} as never, {} as never);
  const waitlists = {
    isOpen: facade.isOpen.bind(facade),
    first: vi.fn(async () => waiting[0] ?? null),
    close: vi.fn(async (closed: { id: string }) => {
      waiting.splice(
        waiting.findIndex(({ id }) => id === closed.id),
        1,
      );
    }),
  };
  const service = new WaitlistEnrollmentService(
    testDb({ $transaction: (run: (tx: unknown) => unknown) => run({}) }),
    commands as never,
    { lock: vi.fn(async () => session) } as never,
    {
      read: vi.fn(async () => new Map([['gs1', { free }]])),
    } as never,
    waitlists as never,
    {
      bookingWindowIn: vi.fn(async () => ({ waitlistCutoffMinutes: 120 })),
    } as never,
  );
  return { service, commands, waitlists, waiting };
}

const refusal = (code: keyof typeof ErrorCode, status = HttpStatus.CONFLICT) =>
  new AppException(ErrorCode[code], status);

describe('WaitlistEnrollmentService', () => {
  it('books the line in turn while the seats last', async () => {
    const { service, commands, waiting } = setup(
      [entry('a'), entry('b'), entry('c')],
      2,
    );
    expect(await service.enroll('gs1')).toBe(2);
    expect(
      commands.createFromWaitlist.mock.calls.map(([seat]) => seat),
    ).toEqual([
      { entry: entry('a'), inTurn: true },
      { entry: entry('b'), inTurn: true },
    ]);
    expect(waiting).toEqual([entry('c')]);
  });

  it('lets the head of the line block the guests behind', async () => {
    const { service, commands } = setup([entry('a', 2), entry('b')], 1);
    expect(await service.enroll('gs1')).toBe(0);
    expect(commands.createFromWaitlist).not.toHaveBeenCalled();
  });

  it('closes a guest who cannot be booked and goes on to the next', async () => {
    const { service, commands, waitlists } = setup(
      [entry('banned'), entry('b')],
      1,
    );
    commands.createFromWaitlist.mockRejectedValueOnce(
      refusal('CLIENT_BANNED', HttpStatus.FORBIDDEN),
    );
    expect(await service.enroll('gs1')).toBe(1);
    expect(waitlists.close).toHaveBeenCalledWith(
      entry('banned'),
      { status: GroupWaitlistStatus.FAILED, failReason: 'CLIENT_BANNED' },
      expect.anything(),
    );
    expect(commands.createFromWaitlist).toHaveBeenLastCalledWith({
      entry: entry('b'),
      inTurn: true,
    });
  });

  it('looks at the line again when it moved, and gives up after three tries', async () => {
    const { service, commands, waitlists } = setup([entry('a')], 1);
    commands.createFromWaitlist.mockRejectedValue(
      refusal('GROUP_SESSION_CONCURRENT_UPDATE'),
    );
    expect(await service.enroll('gs1')).toBe(0);
    expect(commands.createFromWaitlist).toHaveBeenCalledTimes(4);
    expect(waitlists.close).not.toHaveBeenCalled();
  });

  it('lets an unexpected error go to the queue', async () => {
    const { service, commands } = setup([entry('a')], 1);
    commands.createFromWaitlist.mockRejectedValueOnce(new Error('db down'));
    await expect(service.enroll('gs1')).rejects.toThrow('db down');
  });
});
