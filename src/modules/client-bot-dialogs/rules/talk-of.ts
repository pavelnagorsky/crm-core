import {
  ClientBotAuthor,
  ClientBotMessage,
  ClientBotMessageStatus,
} from '@prisma/client';
import { hideContacts } from '../../ai-model/rules/hide-contacts.js';
import { ClientBotEventType } from '../../client-bot/enums/client-bot-event-type.enum.js';
import { ClientScreen } from '../../client-bot/interfaces/client-screen.interface.js';
import { screenText } from '../../client-bot/rules/client-screen.js';
import { DialogChoice } from '../interfaces/dialog-choice.type.js';
import { TalkLine } from '../interfaces/talk-line.interface.js';
import { Talk } from '../interfaces/talk.interface.js';

type Row = Pick<
  ClientBotMessage,
  | 'id'
  | 'author'
  | 'kind'
  | 'text'
  | 'photoKey'
  | 'payload'
  | 'status'
  | 'createdAt'
>;

const kindOf = (type: ClientBotEventType) => type.toUpperCase();

/** What a person did besides writing. */
const DEEDS: Record<string, string> = {
  [kindOf(ClientBotEventType.PHOTO)]: '[прислал фото, бот его не видит]',
  [kindOf(ClientBotEventType.OTHER)]: '[прислал голосовое или файл]',
  [kindOf(ClientBotEventType.CONTACT)]: '[поделился номером]',
};

type BotPayload = { screen?: ClientScreen; choices?: DialogChoice[] };

/** The talk, the oldest first; null: nothing waits for an answer. */
export function talkOf(rows: readonly Row[]): Talk | null {
  const isFresh = ({ status, text }: Row) =>
    status === ClientBotMessageStatus.UNANSWERED && !!text;
  const fresh = rows.filter(isFresh);
  if (!fresh.length) return null;
  return {
    before: rows.filter((row) => !isFresh(row)).flatMap(lineOf),
    fresh: fresh.map(({ text }) => hideContacts(text!)),
    lastId: fresh.at(-1)!.id,
    until: fresh.at(-1)!.createdAt,
    serverButtons: rows.flatMap(serverButtonsOf),
  };
}

function lineOf(row: Row): TalkLine[] {
  const { author, kind, text, photoKey } = row;
  if (author === ClientBotAuthor.STAFF) {
    const said = [photoKey && '[прислал картинку]', text && hideContacts(text)]
      .filter(Boolean)
      .join(' ');
    return said ? [{ who: 'admin', text: said }] : [];
  }
  if (author === ClientBotAuthor.CLIENT) {
    if (kind === kindOf(ClientBotEventType.PRESS))
      return text ? [{ who: 'client', text: `[нажал «${text}»]` }] : [];
    const said = [DEEDS[kind], text && hideContacts(text)]
      .filter(Boolean)
      .join(' ');
    return said ? [{ who: 'client', text: said }] : [];
  }
  const { screen } = payloadOf(row);
  if (!screen) return text ? [{ who: 'bot', text }] : [];
  const buttons = labelsOf(screen);
  return [
    {
      who: 'bot',
      text: screenText(screen),
      ...(buttons.length && { buttons }),
    },
  ];
}

/** Variants to say are words of the model, the other buttons are made by the server. */
function serverButtonsOf(row: Row): string[] {
  if (row.author !== ClientBotAuthor.BOT) return [];
  const { screen, choices = [] } = payloadOf(row);
  return !screen || choices.some((choice) => choice.do === 'say')
    ? []
    : labelsOf(screen);
}

const payloadOf = ({ payload }: Row) =>
  (payload ?? {}) as unknown as BotPayload;

const labelsOf = ({ buttons }: ClientScreen) =>
  buttons.flat().map(({ label }) => label);
