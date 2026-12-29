import { ClientBotMessage, Prisma } from '@prisma/client';
import { addMinutes } from 'date-fns';
import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
import { ClientBotWords } from './client-bot-words.service.js';

type Where = Prisma.ClientBotMessageWhereInput;
type Row = Pick<
  ClientBotMessage,
  'author' | 'kind' | 'text' | 'dialogId' | 'createdAt'
>;

const NOON = new Date('2026-12-30T09:00:00Z');
const after = (minutes: number) => addMinutes(NOON, minutes);

const row = (minute: number, over: Partial<Row>): Row => ({
  author: 'CLIENT',
  kind: 'TEXT',
  text: `at ${minute}`,
  dialogId: null,
  createdAt: after(minute),
  ...over,
});
const said = (minute: number, kind = 'TEXT') => row(minute, { kind });
const staff = (minute: number) =>
  row(minute, { author: 'STAFF', kind: 'STAFF_ANSWER' });
const ai = (minute: number, over: Partial<Row> = {}) =>
  row(minute, { author: 'BOT', kind: 'ANSWER', dialogId: 'dialog', ...over });

/** The part of Prisma conditions the service uses. */
function matches(item: Row, { chatId: _, OR, ...where }: Where): boolean {
  if (OR && !OR.some((one) => matches(item, one))) return false;
  return Object.entries(where).every(([field, condition]) => {
    const value = item[field as keyof Row];
    if (typeof condition !== 'object') return value === condition;
    const { gt, not, in: list } = condition as Record<string, unknown>;
    if (gt) return value! > (gt as Date);
    if (list) return (list as unknown[]).includes(value);
    return value !== not;
  });
}

function setup(rows: Row[]) {
  const found = ({ where, take }: Prisma.ClientBotMessageFindManyArgs) =>
    rows
      .filter((item) => matches(item, where!))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, take);
  const db = {
    clientBotMessage: {
      findFirst: async (args: Prisma.ClientBotMessageFindManyArgs) =>
        found(args)[0] ?? null,
      findMany: async (args: Prisma.ClientBotMessageFindManyArgs) =>
        found(args),
    },
  } as never;
  const texts = (items: { text: string | null }[]) =>
    items.map(({ text }) => text);
  return {
    // Whatever goes in a transaction must not read past it.
    forBot: async () =>
      texts(
        await inTransaction(db, () =>
          new ClientBotWords(testDb()).forBot('chat', NOON),
        ),
      ),
    lastText: () =>
      inTransaction(db, () => new ClientBotWords(testDb()).lastText('chat')),
    forPerson: async (take = 3) =>
      texts(await new ClientBotWords(testDb(db)).forPerson('chat', NOON, take)),
  };
}

describe('ClientBotWords', () => {
  it('the bot gets the texts after the last answer of a person, the oldest first', async () => {
    const { forBot } = setup([said(-10), staff(-5), said(0), said(2)]);
    expect(await forBot()).toEqual(['at 0', 'at 2']);
  });

  it('what the AI has answered is not left to the bot, yet a person sees it', async () => {
    const { forBot, forPerson } = setup([said(0), ai(1), said(2)]);
    expect(await forBot()).toEqual(['at 2']);
    expect(await forPerson()).toEqual(['at 0', 'at 2']);
  });

  it('a question passed on is not answered, whatever its words are', async () => {
    const passed = ai(1, { kind: 'PASSED_ON', text: 'Уже спрашиваю.' });
    expect(await setup([said(0), passed]).forBot()).toEqual(['at 0']);
    const answer = ai(1, { text: 'Передал бы, но знаю сам.' });
    expect(await setup([said(0), answer]).forBot()).toEqual([]);
  });

  it('a screen of the bot and an answer that has not gone are no answers', async () => {
    const { forBot } = setup([
      said(0),
      ai(1, { dialogId: null }),
      ai(2, { text: null }),
    ]);
    expect(await forBot()).toEqual(['at 0']);
  });

  it('nothing older than an hour before the question', async () => {
    const { forBot, forPerson } = setup([said(-61), said(-59)]);
    expect(await forBot()).toEqual(['at -59']);
    expect(await forPerson()).toEqual(['at -59']);
  });

  it('a person sees photos too, the last ones; nobody sees presses', async () => {
    const { forBot, forPerson } = setup([
      said(0),
      said(1, 'PHOTO'),
      said(2, 'PRESS'),
      said(3),
    ]);
    expect(await forPerson(2)).toEqual(['at 1', 'at 3']);
    expect(await forBot()).toEqual(['at 0', 'at 3']);
  });

  it('the last text is of the client, not of a press', async () => {
    const rows = [said(0), staff(1), said(2, 'PRESS')];
    expect(await setup(rows).lastText()).toBe('at 0');
    expect(await setup([]).lastText()).toBeNull();
  });
});
