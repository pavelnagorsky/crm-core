import { HttpStatus } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { ClientBotEventType } from '../../client-bot/enums/client-bot-event-type.enum.js';
import { ClientBotTurn } from '../../client-bot/interfaces/client-bot-turn.interface.js';
import { place, step } from '../testing/fixtures.js';
import { PhoneHandler } from './phone.handler.js';

describe('PhoneHandler', () => {
  const phones = { confirm: vi.fn() };
  const messages = { answer: vi.fn() };
  const booking = { resume: vi.fn() };
  const own = { list: vi.fn() };
  const places = { open: vi.fn(), phoneOf: vi.fn() };
  const registry = { addHandler: vi.fn(), resumeDialog: vi.fn() };
  const handler = new PhoneHandler(
    phones as never,
    messages as never,
    booking as never,
    own as never,
    places as never,
    registry as never,
  );
  const turn = (userId: bigint, status = 'ACTIVE') => {
    const { chat, now } = step();
    return {
      chat: { ...chat, bot: { ...chat.bot, status } },
      event: {
        type: ClientBotEventType.CONTACT,
        phone: '375291234567',
        userId,
        messageId: 1,
      },
      isTest: false,
      now,
    } as unknown as ClientBotTurn;
  };
  const said = () => JSON.stringify(messages.answer.mock.calls);

  beforeEach(() => {
    vi.resetAllMocks();
    booking.resume.mockResolvedValue(false);
    registry.resumeDialog.mockResolvedValue(false);
  });

  it('takes only the own phone of the person', async () => {
    await handler.handle(turn(8n));
    expect(phones.confirm).not.toHaveBeenCalled();
    expect(said()).toContain('Поделитесь своим номером');
  });

  it('goes on with the visit and the question, else shows bookings', async () => {
    booking.resume.mockResolvedValueOnce(true);
    await handler.handle(turn(7n));
    expect(registry.resumeDialog).toHaveBeenCalledWith('chat');

    registry.resumeDialog.mockResolvedValueOnce(true);
    await handler.handle(turn(7n));
    expect(own.list).not.toHaveBeenCalled();

    await handler.handle(turn(7n));
    expect(own.list).toHaveBeenCalledOnce();
  });

  it('only shows bookings in a bot switched off', async () => {
    await handler.handle(turn(7n, 'PAUSED'));
    expect(booking.resume).not.toHaveBeenCalled();
    expect(registry.resumeDialog).not.toHaveBeenCalled();
    expect(own.list).toHaveBeenCalledOnce();
  });

  it('shows where to book when the phone is not a phone', async () => {
    phones.confirm.mockRejectedValue(
      new AppException(
        ErrorCode.CLIENT_BOT_PHONE_INVALID,
        HttpStatus.UNPROCESSABLE_ENTITY,
      ),
    );
    places.open.mockResolvedValue([place()]);
    places.phoneOf.mockResolvedValue('+375 17 200-00-00');
    await handler.handle(turn(7n));
    expect(said()).toContain('по телефону +375 17 200-00-00 или на странице');
    expect(said()).toContain('https://klendo.by/b/lokon');
    expect(own.list).not.toHaveBeenCalled();
  });
});
