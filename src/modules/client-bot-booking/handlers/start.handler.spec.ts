import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientBotEventType } from '../../client-bot/enums/client-bot-event-type.enum.js';
import { ClientBotTurn } from '../../client-bot/interfaces/client-bot-turn.interface.js';
import { booking, step } from '../testing/fixtures.js';
import { StartHandler } from './start.handler.js';

describe('StartHandler', () => {
  const links = { open: vi.fn() };
  const brands = { findName: vi.fn() };
  const settings = { of: vi.fn() };
  const chats = { chooseLocation: vi.fn() };
  const messages = { answer: vi.fn(), send: vi.fn(), noteStart: vi.fn() };
  const visits = { find: vi.fn() };
  const guide = { invite: vi.fn() };
  const handler = new StartHandler(
    links as never,
    brands as never,
    settings as never,
    chats as never,
    messages as never,
    visits as never,
    guide as never,
    { addHandler: vi.fn() } as never,
  );
  const start = (code: string | null) =>
    handler.handle({
      ...step(),
      event: { type: ClientBotEventType.START, code },
      receivedId: 'received',
    } as unknown as ClientBotTurn);

  beforeEach(() => {
    vi.resetAllMocks();
    brands.findName.mockResolvedValue('Локон');
    settings.of.mockResolvedValue({ greeting: null });
  });

  it('shows the booking of a link every time it is opened', async () => {
    links.open.mockResolvedValue({ bookingId: 'booking' });
    visits.find.mockResolvedValue({
      ...booking(),
      location: { timezone: 'Europe/Minsk', address: null },
    });
    await start('code');
    await start('code');
    expect(messages.send).toHaveBeenCalledTimes(2);
    for (const [draft] of messages.send.mock.calls)
      expect(draft.dedupeKey).toBeUndefined();
    expect(guide.invite).not.toHaveBeenCalled();
  });

  it('offers to book when the visit of the link has passed', async () => {
    links.open.mockResolvedValue({ bookingId: 'booking', locationId: 'loc' });
    visits.find.mockResolvedValue({
      ...booking({ startAt: new Date('2026-12-29T09:00:00Z') }),
    });
    await start('code');
    expect(messages.send).not.toHaveBeenCalled();
    expect(guide.invite).toHaveBeenCalledOnce();
  });

  it('remembers the location and the source of a link', async () => {
    const target = {
      locationId: 'loc',
      serviceId: null,
      staffId: 'olga',
      source: 'instagram',
    };
    links.open.mockResolvedValue({ ...target, bookingId: null });
    await start('code');
    expect(chats.chooseLocation).toHaveBeenCalledWith('chat', 'loc');
    expect(messages.noteStart).toHaveBeenCalledWith('received', target);
    expect(guide.invite).toHaveBeenCalledWith(expect.anything(), target);
  });

  it('greets without a link', async () => {
    await start(null);
    expect(links.open).not.toHaveBeenCalled();
    expect(messages.answer).toHaveBeenCalledOnce();
    expect(guide.invite).toHaveBeenCalledOnce();
  });
});
