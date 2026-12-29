import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AiModel } from '../../ai-model/ai-model.js';
import { nothingSpent } from '../../ai-model/rules/ask-model.js';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import { DialogEnding } from '../interfaces/dialog-ending.interface.js';
import { NOW, context, linesOf } from '../testing/fixtures.js';
import { DialogAnswerer } from './dialog-answerer.service.js';
import { DialogTools } from './dialog-tools.service.js';
import { ReplyVerifier } from './reply-verifier.service.js';
import { ClientConversations } from '../../client-bot-conversations/services/client-conversations.service.js';

type Said = { text?: string; calls?: [string, unknown][] };

const ask = vi.fn();
const run = vi.fn();
const answer = vi.fn();
const faultOf = vi.fn();
const passOn = vi.fn();
const answerer = new DialogAnswerer(
  { name: 'model', complete: ask } as unknown as AiModel,
  { specs: [], run } as unknown as DialogTools,
  { answer } as unknown as ClientBotMessages,
  { faultOf } as unknown as ReplyVerifier,
  { ask: passOn } as unknown as ClientConversations,
);

function says(...steps: Said[]): void {
  for (const { text = '', calls = [] } of steps)
    ask.mockResolvedValueOnce({
      text,
      toolCalls: calls.map(([name, input], index) => ({
        id: `call${index}`,
        name,
        arguments: JSON.stringify(input),
      })),
      isCut: false,
      usage: { inputTokens: 10, outputTokens: 1, cost: 0 },
    });
}

const reply = (signal = new AbortController().signal, more = {}) =>
  answerer.answer(
    { ...context(), ...more },
    {
      before: [],
      fresh: ['Сколько стоит маникюр?'],
      lastId: 'message',
      until: NOW,
      serverButtons: [],
    },
    nothingSpent(),
    signal,
  );

async function sent({ act }: DialogEnding): Promise<string> {
  await act();
  return linesOf(answer.mock.lastCall![1] as Parameters<typeof linesOf>[0]);
}

describe('DialogAnswerer', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    faultOf.mockResolvedValue(null);
  });

  it('sends words that agree with the data', async () => {
    says({ text: 'Маникюр - 45 BYN.' });
    expect(await sent(await reply())).toBe('Маникюр - 45 BYN.');
  });

  it('sends nothing itself', async () => {
    says({ text: 'Маникюр - 45 BYN.' });
    await reply();
    expect(answer).not.toHaveBeenCalled();
  });

  it('asks to write false words again', async () => {
    says({ text: 'Маникюр - 30 BYN.' }, { text: 'Маникюр - 45 BYN.' });
    expect(await sent(await reply())).toBe('Маникюр - 45 BYN.');
  });

  it('passes the question to a person after false words twice', async () => {
    says({ text: 'Маникюр - 30 BYN.' }, { text: 'Маникюр - 31 BYN.' });
    await (await reply()).act();
    expect(passOn).toHaveBeenCalledOnce();
    expect(answer).not.toHaveBeenCalled();
    expect(ask).toHaveBeenCalledTimes(2);
    // Words that are false by their look are not worth a second question.
    expect(faultOf).not.toHaveBeenCalled();
  });

  it('says nothing the salon has not said', async () => {
    faultOf.mockResolvedValue('В данных салона этого нет.');
    says({ text: 'Да, вай-фай есть.' }, { text: 'Вай-фай обычно есть.' });
    await (await reply()).act();
    expect(passOn).toHaveBeenCalledOnce();
    expect(answer).not.toHaveBeenCalled();
  });

  it('checks the words above the choices too', async () => {
    run.mockResolvedValueOnce({
      text: 'Что выберете? Любая за 5 BYN',
      choices: ['Маникюр', 'Педикюр'],
    });
    says({ calls: [['offer_choices', {}]] }, { text: 'Маникюр или педикюр?' });
    expect(await sent(await reply())).toBe('Маникюр или педикюр?');
  });

  it('ends at the first tool that answers', async () => {
    const act = vi.fn();
    run.mockResolvedValueOnce({ ending: { act } });
    says({
      calls: [
        ['book_visit', {}],
        ['cancel_booking', {}],
      ],
    });
    await (await reply()).act();
    expect(act).toHaveBeenCalled();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('may repeat what a tool has said', async () => {
    run.mockResolvedValueOnce({ forModel: '{"price":"99 BYN"}' });
    says({ calls: [['find_services', {}]] }, { text: 'Стоит 99 BYN.' });
    expect(await sent(await reply())).toBe('Стоит 99 BYN.');
  });

  it('stops after six steps', async () => {
    run.mockResolvedValue({ forModel: 'ничего' });
    says(
      ...Array.from({ length: 5 }, () => ({
        calls: [['find_services', {}]] as [string, unknown][],
      })),
      { text: 'Стоит 5 BYN.' },
    );
    await (await reply()).act();
    expect(passOn).toHaveBeenCalledOnce();
    expect(ask).toHaveBeenCalledTimes(6);
  });

  describe('several things in one message', () => {
    const order: string[] = [];
    beforeEach(() => {
      order.length = 0;
      answer.mockImplementation(() => void order.push('words'));
      passOn.mockImplementation(() => void order.push('person'));
    });
    const ends = (ending = {}) =>
      run.mockResolvedValueOnce({
        ending: { act: () => Promise.resolve(order.push('times')), ...ending },
      });

    it('answers, passes on and shows the times', async () => {
      ends();
      says({
        calls: [
          ['book_visit', { say: 'Маникюр - 45 BYN.', also_ask_admin: true }],
        ],
      });
      await (await reply()).act();
      expect(order).toEqual(['words', 'person', 'times']);
    });

    it('leaves out words without a source and asks a person', async () => {
      ends();
      faultOf.mockResolvedValue('В данных салона этого нет.');
      says({ calls: [['book_visit', { say: 'Парковка есть.' }]] });
      await (await reply()).act();
      expect(order).toEqual(['person', 'times']);
    });

    it('leaves out words that look wrong and asks a person', async () => {
      ends();
      says({ calls: [['book_visit', { say: 'Маникюр - 30 BYN.' }]] });
      await (await reply()).act();
      expect(order).toEqual(['person', 'times']);
    });

    it('asks a person when the words promise it', async () => {
      ends();
      says({
        calls: [
          ['book_visit', { say: 'Маникюр - 45 BYN. Про парковку уточню.' }],
        ],
      });
      await (await reply()).act();
      expect(order).toEqual(['words', 'person', 'times']);
    });

    it('takes a person called beside another tool for a question', async () => {
      ends();
      says({
        calls: [
          ['call_admin', { say: 'Маникюр - 45 BYN.' }],
          ['book_visit', {}],
        ],
      });
      await (await reply()).act();
      expect(run).toHaveBeenCalledOnce();
      expect(order).toEqual(['words', 'person', 'times']);
    });

    it('keeps the tool when the check of the words fails', async () => {
      ends();
      faultOf.mockRejectedValue(new Error('no model'));
      says({ calls: [['book_visit', { say: 'Маникюр - 45 BYN.' }]] });
      await (await reply()).act();
      expect(order).toEqual(['person', 'times']);
    });

    it('passes a question on once', async () => {
      ends({ isPassedOn: true });
      says({
        calls: [
          ['call_admin', { say: 'Маникюр - 45 BYN.', also_ask_admin: true }],
        ],
      });
      await (await reply()).act();
      expect(order).toEqual(['words', 'times']);
    });
  });

  it('passes on what is for a person, whatever the model answers', async () => {
    says({ text: 'Маникюр - 45 BYN.' });
    const ending = await reply(undefined, { isForPerson: true });
    expect(await sent(ending)).toBe('Маникюр - 45 BYN.');
    expect(passOn).toHaveBeenCalledOnce();
  });

  it('never calls a question for a person off topic', async () => {
    const act = vi.fn();
    run.mockResolvedValueOnce({ ending: { act, isOffTopic: true } });
    says({ calls: [['off_topic', {}]] });
    await (await reply(undefined, { isForPerson: true })).act();
    expect(act).not.toHaveBeenCalled();
    expect(passOn).toHaveBeenCalledOnce();
  });

  it('breaks off when stopped', async () => {
    says({ calls: [['find_services', {}]] });
    await expect(reply(AbortSignal.abort())).rejects.toThrow();
    expect(run).not.toHaveBeenCalled();
  });
});
