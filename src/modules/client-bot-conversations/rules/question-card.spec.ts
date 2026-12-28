import { ClientBotConversationStatus } from '@prisma/client';
import { DialogUnreachable } from '../enums/dialog-unreachable.enum.js';
import { QuestionFacts } from '../interfaces/question-facts.interface.js';
import { questionCard } from './question-card.js';

const facts = (over: Partial<QuestionFacts> = {}): QuestionFacts => ({
  id: 'conversation',
  status: ClientBotConversationStatus.WAITING,
  name: 'Анна',
  phone: '+375291234567',
  placeName: 'STUDIO 12, Центр',
  isMuted: false,
  unreachable: null,
  leader: null,
  isWaiting: true,
  isReminded: false,
  isReleased: false,
  texts: ['Можно с собакой?', null],
  booking: 'суббота, 2 января, 18:30',
  photoUrl: 'https://files.test/photo.jpg',
  historyUrl: 'https://klendo.test/dialog',
  ...over,
});
const answered = {
  status: ClientBotConversationStatus.HUMAN,
  isWaiting: false,
};

describe('questionCard', () => {
  it('a waiting question', () => {
    expect(questionCard(facts())).toEqual({
      id: 'conversation',
      tone: 'wait',
      title: 'Клиент ждёт ответа',
      subject: 'Анна',
      lines: ['«Можно с собакой?»', 'Фото'],
      notes: [
        '+375 29 123-45-67 · STUDIO 12, Центр',
        'Запись: суббота, 2 января, 18:30',
      ],
      photoUrl: 'https://files.test/photo.jpg',
      historyUrl: 'https://klendo.test/dialog',
      actions: ['reply', 'close', 'mute'],
    });
  });

  it('how long the client waits', () => {
    expect(questionCard(facts({ isReminded: true })).title).toBe(
      'Клиент ждёт уже 15 минут',
    );
    expect(
      questionCard(facts({ isReminded: true, isReleased: true })).title,
    ).toBe('Клиент ждёт уже час');
  });

  it('a person without a phone and a name', () => {
    const card = questionCard(facts({ name: ' ', phone: null, booking: null }));
    expect(card.subject).toBe('Клиент');
    expect(card.notes).toEqual(['Номер не подтверждён · STUDIO 12, Центр']);
  });

  it('whoever has answered writes more or gives the talk back', () => {
    const card = questionCard(
      facts({ ...answered, leader: { name: 'Мария', isViewer: true } }),
    );
    expect(card).toMatchObject({
      title: 'Ответ отправлен',
      lines: [],
      photoUrl: null,
      actions: ['writeMore', 'release'],
    });
    expect(card.notes.at(-1)).toBe(
      'Разговор ведёте вы, бот пока молчит. Он вернётся сам, если клиент не напишет 2 часа или долго ждёт ответа.',
    );
  });

  it('others see who answers and may take over', () => {
    expect(
      questionCard(
        facts({ ...answered, leader: { name: 'Мария', isViewer: false } }),
      ),
    ).toMatchObject({
      title: 'Отвечает Мария',
      lines: [],
      actions: ['takeOver'],
    });
  });

  it('after the reminder others see what the client waits for', () => {
    const card = questionCard(
      facts({
        status: ClientBotConversationStatus.HUMAN,
        isReminded: true,
        leader: { name: 'Мария', isViewer: false },
      }),
    );
    expect(card).toMatchObject({
      tone: 'wait',
      title: 'Клиент ждёт уже 15 минут',
      lines: ['«Можно с собакой?»', 'Фото'],
      actions: ['takeOver'],
    });
    expect(card.notes.at(-1)).toBe('Отвечает Мария');
  });

  it('a closed question and a muted person', () => {
    expect(
      questionCard(facts({ status: ClientBotConversationStatus.CLOSED })),
    ).toMatchObject({ title: 'Вопрос закрыт', actions: [] });
    expect(questionCard(facts({ isMuted: true }))).toMatchObject({
      title: 'Бот больше не отвечает',
      actions: ['unmute'],
    });
  });

  it('nobody offers to answer a person who has stopped the bot', () => {
    const card = questionCard(
      facts({ unreachable: DialogUnreachable.BLOCKED }),
    );
    expect(card.actions).toEqual(['close']);
    expect(card.notes.at(-1)).toBe(
      'Клиент остановил бота, написать ему отсюда нельзя.',
    );
  });

  it('cuts a very long text', () => {
    const [line] = questionCard(facts({ texts: ['я'.repeat(900)] })).lines;
    expect(line).toHaveLength(703);
    expect(line.endsWith('…»')).toBe(true);
  });
});
