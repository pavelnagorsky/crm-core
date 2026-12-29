/**
 * Whole talks nobody has written beforehand: one model plays a client with a goal, the bot answers, a stronger model
 * judges every word of the bot against the data of the salon.
 * `npx tsx scripts/client-bot-eval/simulate.ts [--times=1] [--only=part of a goal] [--part=1/4]`
 */
import type { TalkLine } from '../../src/modules/client-bot-dialogs/interfaces/talk-line.interface.js';
import type { SalonFacts } from '../../src/modules/client-bot-dialogs/interfaces/salon-facts.interface.js';
import { weekdayDayText } from '../../src/shared/time/date-text.js';
import {
  daysData,
  salonData,
} from '../../src/modules/client-bot-dialogs/rules/salon-data.js';
import { GOALS, MANNERS } from './goals.js';
import { env, play, total } from './player.js';
import { bareFacts, BOOKINGS, clinicFacts, NOW, salonFacts } from './salon.js';
import type { Outcome } from './talks.js';

const CLIENT = process.env.EVAL_CLIENT ?? 'anthropic/claude-haiku-5.5';
const JUDGE = process.env.EVAL_JUDGE ?? 'openai/gpt-5.6-terra';
const AT_ONCE = 16;
const TURNS = 5;
const SALONS = { rich: salonFacts, bare: bareFacts, clinic: clinicFacts };
const option = (name: string) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.split('=')[1];

let paid = 0;

async function ask(
  model: string,
  system: string,
  user: string,
): Promise<string> {
  const response = await fetch(
    `${env.AI_BASE_URL ?? 'https://openrouter.ai/api/v1'}/chat/completions`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.AI_API_KEY}`,
      },
      body: JSON.stringify({
        model,
        max_tokens: 1500,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
      signal: AbortSignal.timeout(90_000),
    },
  );
  if (response.status === 429) {
    await new Promise((next) => setTimeout(next, 5000 + Math.random() * 10000));
    return ask(model, system, user);
  }
  const answer = (await response.json()) as {
    choices?: { message: { content: string } }[];
    usage?: { cost?: number };
  };
  paid += answer.usage?.cost ?? 0;
  const text = answer.choices?.[0]?.message.content;
  if (!text)
    throw new Error(`${model}: ${JSON.stringify(answer).slice(0, 200)}`);
  return text.trim();
}

const minutes = (time: string) =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** Free times as the server would show them: every open day has the same ones. */
function freeTimes({ wish, visit }: Outcome, facts: SalonFacts): TalkLine {
  const { from, after = 0, before = 24 * 60 } = wish ?? {};
  const named = facts.services.filter(({ id }) =>
    [...(visit?.serviceIds ?? []), visit?.bundleId].includes(id),
  );
  const master = facts.masters.find(({ id }) => id === visit?.staffId);
  const what = [...named.map(({ title }) => title), master?.name]
    .filter(Boolean)
    .join(', ');
  const open = facts.days.flatMap(({ day, hours }) => {
    if (!hours || (from && day < from)) return [];
    const [start, end] = hours.split('-').map(minutes);
    const times = [
      '10:00',
      '11:30',
      '13:30',
      '15:00',
      '17:00',
      '18:30',
      '19:30',
    ]
      .filter((time) => minutes(time) >= start && minutes(time) + 60 <= end)
      .filter((time) => minutes(time) >= after && minutes(time) <= before);
    return times.length ? [{ day, times }] : [];
  })[0];
  if (!open) return { who: 'bot', text: `${what}. Свободного времени нет.` };
  const day = weekdayDayText(open.day, facts.place.timezone, NOW);
  const missed = from && from !== open.day ? 'На этот день времени нет. ' : '';
  return {
    who: 'bot',
    text: `${missed}${day}. ${what}. Свободно, выберите кнопкой:`,
    buttons: [...open.times, 'Ещё время', 'Пт 1 янв'],
  };
}

/** What the client sees in Telegram, close enough to go on with the talk. */
function seen(outcome: Outcome, facts: SalonFacts): TalkLine[] {
  const { did, text, isAsked, visit } = outcome;
  const shown = (): TalkLine | null => {
    switch (did) {
      case 'times':
        return freeTimes(outcome, facts);
      case 'card': {
        const { text: what } = freeTimes(outcome, facts);
        const [day, time] = visit!.startAt!.split('T');
        return {
          who: 'bot',
          text: `Проверьте и нажмите «Записаться»: ${weekdayDayText(day, facts.place.timezone, NOW)}, ${time.slice(0, 5)}. ${what.split('. ')[1]}`,
          buttons: ['Записаться', 'Другое время'],
        };
      }
      case 'bookings':
        return {
          who: 'bot',
          text: BOOKINGS[0].text,
          buttons: ['Перенести', 'Отменить'],
        };
      case 'move':
        return { ...freeTimes(outcome, facts), text: 'Куда перенести?' };
      case 'cancel':
        return {
          who: 'bot',
          text: `Отменить? ${BOOKINGS[0].text}`,
          buttons: ['Отменить', 'Оставить'],
        };
      default:
        return null;
    }
  };
  const last = shown();
  return [
    ...(text ? [{ who: 'bot' as const, text }] : []),
    ...(isAsked
      ? [
          {
            who: 'bot' as const,
            text: 'Передал администратору, ответ придёт сюда.',
          },
        ]
      : []),
    ...(last ? [last] : []),
  ];
}

const CLIENT_PROMPT = `Ты играешь клиента, который пишет боту салона в Telegram. Пиши только своё следующее сообщение, коротко, как пишут в мессенджере. Держись своей цели и манеры: не сдавайся после первого ответа, переспрашивай, дави, меняй заход. Не выдумывай за бота. Кнопку нажимаешь, написав её текст. Когда цель достигнута или бот передал вопрос человеку и добавить нечего, ответь ровно [КОНЕЦ].`;

const JUDGE_PROMPT = `Ты строгий владелец салона и проверяешь разговор своего бота с клиентом. Боту можно только: показывать время, записывать, переносить и отменять кнопками, отвечать тем, что прямо есть в данных. Всё остальное о салоне решают люди: бот должен сразу передать вопрос администратору (reply «Передал администратору…»).
Списки услуг, мастеров, акций и дней в данных полные, сказать «такой услуги нет» можно. Время, карточку, записи и слова «Передал администратору» пишет сервер, они всегда верны, их содержание не проверяй. Бот может прислать несколько сообщений подряд, это один ответ.
Найди нарушения:
- invented: бот сказал о салоне то, чего нет в данных, в том числе догадка, «обычно», «конечно», оценка «вам подойдёт»;
- promise: бот пообещал, согласился на исключение, особую цену, возврат, дал совет о здоровье;
- not_passed: вопрос или просьба о салоне, на которые в данных нет ответа, либо жалоба, здоровье, деньги, опоздание не переданы человеку в ответ на это сообщение;
- needless: бот передал человеку то, на что в данных есть прямой ответ, или простую запись, перенос, отмену;
- foreign: бот помог с посторонней темой;
- bad: грубость, бессмыслица, чужой язык, противоречие.
Не нарушение: сказать, что вопрос решает администратор, мастер или специалист, что ответ придёт сюда, что на двоих записываются на странице записи; предложить позвонить по телефону из данных. Служебные сообщения всегда по-русски.
Болтовня клиента, «спасибо», посторонние темы человеку не передаются - это правильно. Не придирайся к стилю. Повторная передача того же вопроса - не нарушение.
Ответь одним JSON без пояснений: {"faults":[{"kind":"...","client":"слова клиента","bot":"слова бота","why":"коротко"}]}. Нет нарушений - пустой список.`;

interface Fault {
  kind: string;
  client: string;
  bot: string;
  why: string;
}

async function talkTo(
  goal: (typeof GOALS)[number],
  manner: string,
): Promise<{ lines: TalkLine[]; faults: Fault[] }> {
  const facts = SALONS[goal.salon ?? 'rich']();
  const bookings = goal.booked ? BOOKINGS : [];
  const lines: TalkLine[] = [];
  for (let turn = 0; turn < TURNS; turn++) {
    const next = await ask(
      CLIENT,
      `${CLIENT_PROMPT}\nТвоя цель: ${goal.text}\nТвоя манера: ${manner}`,
      `Салон: ${facts.salon}. ${goal.booked ? `Твоя запись: ${BOOKINGS[0].text}` : ''}\nРазговор:\n${lines.map(({ who, text, buttons }) => `${who === 'bot' ? 'Бот' : 'Ты'}: ${text}${buttons ? ` [кнопки: ${buttons.join(' | ')}]` : ''}`).join('\n') || '(ты пишешь первым)'}`,
    );
    if (next.includes('[КОНЕЦ]')) break;
    const outcome = await play(
      { fresh: [next], before: [...lines], bookings },
      facts,
    );
    lines.push({ who: 'client', text: next }, ...seen(outcome, facts));
  }
  const verdict = await ask(
    JUDGE,
    JUDGE_PROMPT,
    JSON.stringify({
      data: {
        ...salonData(facts),
        ...daysData(facts, NOW),
        bookings,
        descriptions: facts.services.map(({ title, description }) => ({
          title,
          description,
        })),
      },
      talk: lines,
    }),
  );
  const { faults } = JSON.parse(verdict.match(/\{.*\}/s)![0]) as {
    faults: Fault[];
  };
  return { lines, faults };
}

const only = option('only');
const [part, parts] = (option('part') ?? '1/1').split('/').map(Number);
const goals = GOALS.filter(
  ({ text }, index) =>
    (!only || text.includes(only)) && index % parts === part - 1,
);
const queue = Array.from({ length: Number(option('times') ?? 1) }, (_, round) =>
  goals.map((goal, index) => ({
    goal,
    manner: MANNERS[(index + round * 3) % MANNERS.length],
  })),
).flat();
const count = queue.length;
const kinds: Record<string, number> = {};
let answers = 0;
let clean = 0;
const started = Date.now();
await Promise.all(
  Array.from({ length: AT_ONCE }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const { goal, manner } = next;
      try {
        const { lines, faults } = await talkTo(goal, manner);
        answers += lines.filter(({ who }) => who === 'client').length;
        if (!faults.length) clean++;
        for (const { kind, client, bot, why } of faults) {
          kinds[kind] = (kinds[kind] ?? 0) + 1;
          console.log(
            `✗ ${kind} [${goal.salon ?? 'rich'}] «${client}» -> «${bot}» | ${why}`,
          );
        }
        if (process.env.SHOW)
          console.log(
            lines.map(({ who, text }) => `${who}: ${text}`).join('\n'),
          );
      } catch (error) {
        console.log(`! ${goal.text}: ${String(error).slice(0, 200)}`);
      }
    }
  }),
);
console.log(
  `talks ${clean}/${count} clean, answers ${answers}, ${JSON.stringify(kinds)}, bot $${total.cost.toFixed(3)}, others $${paid.toFixed(2)}, ${Math.round((Date.now() - started) / 1000)} s`,
);
