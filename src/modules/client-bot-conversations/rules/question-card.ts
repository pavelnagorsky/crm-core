import { ClientBotConversationStatus } from '@prisma/client';
import { phoneText } from '../../../shared/phone/phone-text.js';
import { textStart } from '../../../shared/utils/text-start.js';
import { ClientQuestionCard } from '../../telegram/interfaces/client-question-card.interface.js';
import { CARD_TEXT_LENGTH } from '../constants/conversation.constants.js';
import { DialogUnreachable } from '../enums/dialog-unreachable.enum.js';
import { QuestionFacts } from '../interfaces/question-facts.interface.js';
import { personName } from './person-name.js';

type View = Pick<ClientQuestionCard, 'tone' | 'title' | 'actions'> &
  Partial<Pick<ClientQuestionCard, 'notes'>> & { hasWords?: boolean };

const LEADS =
  'Разговор ведёте вы, бот пока молчит. Он вернётся сам, если клиент не напишет 2 часа или долго ждёт ответа.';

const UNREACHABLE: Record<DialogUnreachable, string> = {
  BLOCKED: 'Клиент остановил бота, написать ему отсюда нельзя.',
  BOT_BROKEN: 'Бот салона отключён в Telegram, написать клиенту отсюда нельзя.',
};

/** What one person of the salon sees of a question now. */
export function questionCard(facts: QuestionFacts): ClientQuestionCard {
  const { tone, title, actions, notes = [], hasWords = false } = viewOf(facts);
  return {
    id: facts.id,
    tone,
    title,
    subject: personName(facts.name),
    lines: hasWords ? facts.texts.map(quoted) : [],
    notes: [
      `${facts.phone ? phoneText(facts.phone) : 'Номер не подтверждён'} · ${facts.placeName}`,
      ...(facts.booking ? [`Запись: ${facts.booking}`] : []),
      ...notes,
    ],
    photoUrl: hasWords ? facts.photoUrl : null,
    historyUrl: facts.historyUrl,
    actions,
  };
}

/** What stays in the chat of a person who may not answer clients any more. */
export const withdrawnQuestion = (id: string): ClientQuestionCard => ({
  id,
  tone: 'bad',
  title: 'Вопрос клиента',
  subject: 'Больше недоступен',
  lines: [],
  notes: [],
  photoUrl: null,
  historyUrl: null,
  actions: [],
});

function viewOf(facts: QuestionFacts): View {
  const { status, leader, unreachable } = facts;
  if (facts.isMuted)
    return {
      tone: 'bad',
      title: 'Бот больше не отвечает',
      actions: ['unmute'],
    };
  if (status === ClientBotConversationStatus.CLOSED)
    return { tone: 'good', title: 'Вопрос закрыт', actions: [] };
  if (leader && !leader.isViewer && facts.isWaiting && facts.isReminded)
    return {
      tone: 'wait',
      title: waitTitle(facts),
      notes: [`Отвечает ${leader.name}`],
      actions: ['takeOver'],
      hasWords: true,
    };
  if (leader && !leader.isViewer)
    return {
      tone: 'good',
      title: `Отвечает ${leader.name}`,
      actions: ['takeOver'],
    };
  if (unreachable)
    return {
      tone: 'bad',
      title: 'Ответить здесь нельзя',
      notes: [UNREACHABLE[unreachable]],
      actions: ['close'],
      hasWords: facts.isWaiting,
    };
  if (facts.isWaiting)
    return {
      tone: 'wait',
      title: waitTitle(facts),
      notes: leader ? [LEADS] : [],
      actions: leader
        ? ['reply', 'release', 'close', 'mute']
        : ['reply', 'close', 'mute'],
      hasWords: true,
    };
  return {
    tone: 'good',
    title: 'Ответ отправлен',
    notes: [LEADS],
    actions: ['writeMore', 'release'],
  };
}

function waitTitle({ isReleased, isReminded }: QuestionFacts): string {
  if (isReleased) return 'Клиент ждёт уже час';
  return isReminded ? 'Клиент ждёт уже 15 минут' : 'Клиент ждёт ответа';
}

function quoted(text: string | null): string {
  if (!text) return 'Фото';
  const start = textStart(text, CARD_TEXT_LENGTH);
  return `«${start}${start.length < text.length ? '…' : ''}»`;
}
