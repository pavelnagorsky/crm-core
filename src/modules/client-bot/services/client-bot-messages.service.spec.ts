import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { ClientBotMessageKind } from '../enums/client-bot-message-kind.enum.js';
import {
  clientScreen,
  pageButton,
  pressButton,
} from '../rules/client-screen.js';
import { ClientBotMessages } from './client-bot-messages.service.js';

describe('ClientBotMessages', () => {
  const rows = {
    createManyAndReturn: vi.fn(),
    updateMany: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
  };
  const db = {
    clientBotMessage: rows,
    $transaction: vi.fn(),
  };
  const jobs = { send: vi.fn() };
  const sender = { process: vi.fn() };
  const messages = new ClientBotMessages(
    testDb(db),
    jobs as never,
    sender as never,
    { codeFor: async () => null } as never,
  );
  const screen = clientScreen({
    lines: ['Когда?'],
    buttons: [[pressButton('Администратор', { do: 'admin' })]],
  });
  const choices = [
    { label: '17:00', value: { do: 'visit', time: '17:00' }, style: null },
    { label: 'Другой день', value: { do: 'times' }, style: null },
  ];

  beforeEach(() => {
    vi.resetAllMocks();
    db.$transaction.mockImplementation((act: (tx: object) => unknown) =>
      act(db),
    );
    rows.createManyAndReturn.mockImplementation(
      ({ data }: { data: { id: string; sendAt: Date }[] }) => data,
    );
    rows.updateMany.mockResolvedValue({ count: 1 });
  });

  it('counts a visit from the page to the place of the link, whatever start was the last', async () => {
    rows.findMany.mockResolvedValue([
      { payload: { source: null } },
      { payload: null },
      { payload: { source: 'INSTAGRAM' } },
    ]);
    const button = pageButton('Записаться', 'https://klendo.by/b/lokon');
    await messages.answer('chat', {
      screen: clientScreen({ lines: ['Запишитесь'], buttons: [[button]] }),
    });
    const [{ data }] = rows.createManyAndReturn.mock.calls[0];
    expect(data[0].payload.screen.buttons[0][0].url).toContain(
      'utm_source=instagram',
    );
  });

  it('numbers the choices and keeps what they stand for', async () => {
    const id = await messages.answer('chat', { screen, choices });
    const [{ data }] = rows.createManyAndReturn.mock.calls[0];
    expect(data[0]).toMatchObject({ id, chatId: 'chat', author: 'BOT' });
    expect(data[0].payload.choices).toEqual(choices.map(({ value }) => value));
    expect(data[0].payload.screen.buttons.flat()).toEqual([
      expect.objectContaining({ press: { do: 'choice', id, index: 0 } }),
      expect.objectContaining({ press: { do: 'choice', id, index: 1 } }),
      expect.objectContaining({ press: { do: 'admin' } }),
    ]);
    expect(sender.process).toHaveBeenCalledWith(id);
  });

  it('keeps the kind of the answer: an ordinary one or a question passed on', async () => {
    await messages.answer('chat', { screen });
    await messages.answer('chat', {
      screen,
      kind: ClientBotMessageKind.PASSED_ON,
    });
    await messages.answer('chat', {
      screen,
      kind: ClientBotMessageKind.PASSED_ON,
      instead: 'pressed',
    });
    expect(
      rows.createManyAndReturn.mock.calls.map(([{ data }]) => data[0].kind),
    ).toEqual(['ANSWER', 'PASSED_ON']);
    expect(rows.updateMany.mock.calls[0][0].data.kind).toBe('PASSED_ON');
  });

  it('turns the pressed message of this chat into the answer', async () => {
    await expect(
      messages.answer('chat', { screen, choices, instead: 'pressed' }),
    ).resolves.toBe('pressed');
    const { where, data } = rows.updateMany.mock.calls[0][0];
    expect(where).toMatchObject({
      id: 'pressed',
      chatId: 'chat',
      author: { not: 'CLIENT' },
    });
    expect(data.payload.screen.buttons[0][0].press).toEqual({
      do: 'choice',
      id: 'pressed',
      index: 0,
    });
    expect(rows.createManyAndReturn).not.toHaveBeenCalled();
    expect(sender.process).toHaveBeenCalledWith('pressed');
  });

  it('takes no unique key in place: another message may hold it', async () => {
    await messages.replace('pressed', {
      chatId: 'chat',
      kind: 'BOOKING_MOVED',
      dedupeKey: 'booking:BOOKING_MOVED:4:chat',
    });
    expect(rows.updateMany.mock.calls[0][0].data.dedupeKey).toBeNull();
  });

  it('delivers nothing when there is no such message', async () => {
    rows.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      messages.replace('foreign', { chatId: 'chat', kind: 'ANSWER' }),
    ).resolves.toBeNull();
    expect(jobs.send).not.toHaveBeenCalled();
    expect(sender.process).not.toHaveBeenCalled();
  });

  it('sends a message with a known key once', async () => {
    rows.createManyAndReturn.mockResolvedValue([]);
    await expect(
      messages.send({ chatId: 'chat', kind: 'X', dedupeKey: 'known' }),
    ).resolves.toBeNull();
    expect(sender.process).not.toHaveBeenCalled();
  });

  it('leaves a failed delivery to the queue', async () => {
    sender.process.mockRejectedValue(new Error('no bot'));
    await expect(messages.answer('chat', { screen })).resolves.toEqual(
      expect.any(String),
    );
    expect(jobs.send).toHaveBeenCalled();
  });

  it('reads a choice only of a message that still has it', async () => {
    rows.findFirst.mockResolvedValue({
      payload: { choices: [{ do: 'visit' }] },
    });
    const press = { id: 'message', index: 0 };
    await expect(messages.choiceOf('chat', press)).resolves.toEqual({
      do: 'visit',
    });
    expect(rows.findFirst.mock.calls[0][0].where).toMatchObject({
      id: 'message',
      chatId: 'chat',
    });
    await expect(
      messages.choiceOf('chat', { ...press, index: 1 }),
    ).resolves.toBeNull();
    rows.findFirst.mockResolvedValue(null);
    await expect(messages.choiceOf('chat', press)).resolves.toBeNull();
  });
});
