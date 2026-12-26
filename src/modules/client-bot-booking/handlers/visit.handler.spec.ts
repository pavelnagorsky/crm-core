import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OLD_BUTTON } from '../../client-bot/constants/client-bot.constants.js';
import { ClientBotEventType } from '../../client-bot/enums/client-bot-event-type.enum.js';
import { ClientBotTurn } from '../../client-bot/interfaces/client-bot-turn.interface.js';
import { step } from '../testing/fixtures.js';
import { VisitHandler } from './visit.handler.js';

describe('VisitHandler', () => {
  const drafts = { findLive: vi.fn(), bookingOf: vi.fn() };
  const booking = { confirm: vi.fn(), tellBooked: vi.fn(), otherTime: vi.fn() };
  const handler = new VisitHandler(
    drafts as never,
    booking as never,
    { addHandler: vi.fn() } as never,
  );
  const press = (name: 'confirm' | 'otherTime') =>
    handler.handle({
      ...step(),
      pressedId: 'card',
      event: {
        type: ClientBotEventType.PRESS,
        press: { do: name, id: 'draft' },
      },
    } as unknown as ClientBotTurn);

  beforeEach(() => {
    vi.resetAllMocks();
    drafts.findLive.mockResolvedValue(null);
    drafts.bookingOf.mockResolvedValue(null);
  });

  it('shows the booking to the second press of «Записаться»', async () => {
    drafts.bookingOf.mockResolvedValue('booking');
    await expect(press('confirm')).resolves.toBeNull();
    expect(drafts.bookingOf).toHaveBeenCalledWith('chat', 'draft');
    expect(booking.tellBooked).toHaveBeenCalledWith(
      expect.objectContaining({ instead: 'card' }),
      'draft',
      'booking',
    );
    expect(booking.confirm).not.toHaveBeenCalled();
  });

  it('calls other buttons of a finished card old', async () => {
    drafts.bookingOf.mockResolvedValue('booking');
    await expect(press('otherTime')).resolves.toBe(OLD_BUTTON);
    expect(booking.tellBooked).not.toHaveBeenCalled();
  });

  it('calls a card of another chat old', async () => {
    await expect(press('confirm')).resolves.toBe(OLD_BUTTON);
  });
});
