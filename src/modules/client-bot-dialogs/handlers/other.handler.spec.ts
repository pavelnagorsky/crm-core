import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientBotTurn } from '../../client-bot/interfaces/client-bot-turn.interface.js';
import { step } from '../testing/fixtures.js';
import { OtherHandler } from './other.handler.js';

const conversations = { addWords: vi.fn() };
const messages = { answer: vi.fn() };
const handler = new OtherHandler(
  conversations as never,
  { guestOf: async () => null } as never,
  messages as never,
  { addHandler: vi.fn(), acceptsDialogs: async () => true } as never,
);
const send = (isTest = false) =>
  handler.handle({ ...step(), isTest } as unknown as ClientBotTurn);

describe('OtherHandler', () => {
  beforeEach(() => vi.resetAllMocks());

  it('tells that the bot reads only text', async () => {
    conversations.addWords.mockResolvedValue(null);
    await send();
    expect(messages.answer).toHaveBeenCalledOnce();
  });

  it('leaves a voice message to the person who leads the talk', async () => {
    conversations.addWords.mockResolvedValue({ status: 'HUMAN' });
    await send();
    expect(messages.answer).not.toHaveBeenCalled();
  });

  it('keeps a test to itself', async () => {
    await send(true);
    expect(conversations.addWords).not.toHaveBeenCalled();
  });
});
