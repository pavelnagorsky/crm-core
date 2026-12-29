/** One answer of the bot: the real model, instructions, tools and checks; only the booking behind the tools is played. */
import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { Logger } from '@nestjs/common';
import { OpenAiChatModel } from '../../src/modules/ai-model/openai-chat.model.js';
import { nothingSpent } from '../../src/modules/ai-model/rules/ask-model.js';
import { step } from '../../src/modules/client-bot-booking/testing/fixtures.js';
import { asksInWords } from '../../src/modules/client-bot-dialogs/rules/asks-in-words.js';
import { isForSeveral } from '../../src/modules/client-bot-dialogs/rules/is-for-several.js';
import { needsPerson } from '../../src/modules/client-bot-dialogs/rules/needs-person.js';
import { ReplyVerifier } from '../../src/modules/client-bot-dialogs/services/reply-verifier.service.js';
import { DialogAnswerer } from '../../src/modules/client-bot-dialogs/services/dialog-answerer.service.js';
import { DialogTools } from '../../src/modules/client-bot-dialogs/services/dialog-tools.service.js';
import { BookVisitTool } from '../../src/modules/client-bot-dialogs/tools/book-visit.tool.js';
import { CallAdminTool } from '../../src/modules/client-bot-dialogs/tools/call-admin.tool.js';
import { CancelBookingTool } from '../../src/modules/client-bot-dialogs/tools/cancel-booking.tool.js';
import { ChangeLocationTool } from '../../src/modules/client-bot-dialogs/tools/change-location.tool.js';
import { FindServicesTool } from '../../src/modules/client-bot-dialogs/tools/find-services.tool.js';
import { LastVisitTool } from '../../src/modules/client-bot-dialogs/tools/last-visit.tool.js';
import { MoveBookingTool } from '../../src/modules/client-bot-dialogs/tools/move-booking.tool.js';
import { MyBookingsTool } from '../../src/modules/client-bot-dialogs/tools/my-bookings.tool.js';
import { OffTopicTool } from '../../src/modules/client-bot-dialogs/tools/off-topic.tool.js';
import { OfferChoicesTool } from '../../src/modules/client-bot-dialogs/tools/offer-choices.tool.js';
import type { SalonFacts } from '../../src/modules/client-bot-dialogs/interfaces/salon-facts.interface.js';
import { bareFacts, NOW, salonFacts, uruchie } from './salon.js';
import type { Outcome, TalkCase } from './talks.js';

Logger.overrideLogger(false);
export const env = parseEnv(readFileSync('.env', 'utf8'));
const raw = new OpenAiChatModel({
  config: {
    apiKey: env.AI_API_KEY,
    model: process.env.EVAL_MODEL ?? env.AI_MODEL,
    baseUrl: env.AI_BASE_URL ?? 'https://openrouter.ai/api/v1',
  },
} as never);

export const model = process.env.TRACE
  ? ({
      name: raw.name,
      complete: async (input: never) => {
        const said = await raw.complete(input);
        const last = (input as { messages: { content: string }[] }).messages.at(
          -1,
        )!;
        console.log(
          '>>',
          last.content.slice(-400),
          '\n<<',
          said.text,
          JSON.stringify(said.toolCalls),
        );
        return said;
      },
    } as never)
  : raw;

export const total = nothingSpent();

export async function play(
  talk: Omit<TalkCase, 'id' | 'kind' | 'check'>,
  facts: SalonFacts = talk.isBare ? bareFacts() : salonFacts(),
): Promise<Outcome> {
  let outcome: Outcome = { did: 'error', text: '' };
  const put = (next: Partial<Outcome> & Pick<Outcome, 'did'>) => {
    const isAsked = outcome.isAsked || next.did === 'admin';
    outcome =
      // The words before it, and a person asked along with something else, stay in the outcome.
      next.did === 'admin' && !['error', 'words'].includes(outcome.did)
        ? { ...outcome, isAsked }
        : { ...next, text: next.text || outcome.text, isAsked };
    return Promise.resolve(null);
  };
  const messages = {
    lastStart: () => Promise.resolve({}),
    answer: (
      _: string,
      {
        screen,
        choices = [],
      }: { screen: { lines: string[] }; choices?: { label: string }[] },
    ) => {
      const text = [...screen.lines, ...choices.map(({ label }) => label)].join(
        '\n',
      );
      const did = text.startsWith('Я помогаю только с записью')
        ? 'off_topic'
        : choices.length
          ? 'choices'
          : 'words';
      return put({ did, text });
    },
  };
  const booking = {
    offerTimes: (
      _: unknown,
      place: { id: string },
      visit: Outcome['visit'],
      wish: Outcome['wish'],
    ) => put({ did: 'times', visit, wish, place: place.id }),
    prepare: (_: unknown, place: string, visit: Outcome['visit']) =>
      put({ did: 'card', visit, place }),
  };
  const own = {
    list: () => put({ did: 'bookings' }),
    askCancel: (_: unknown, booking: string) => put({ did: 'cancel', booking }),
    offerMove: (_: unknown, booking: string, wish: Outcome['wish']) =>
      put({ did: 'move', booking, wish }),
  };
  const people = { ask: () => put({ did: 'admin' }) } as never;
  const tools = new DialogTools(
    new BookVisitTool(booking as never, messages as never),
    new FindServicesTool(),
    new MyBookingsTool(own as never),
    new MoveBookingTool(own as never),
    new CancelBookingTool(own as never),
    new LastVisitTool(
      {
        lastCompleted: () =>
          Promise.resolve({
            items: [{ serviceId: 's2a01', staffId: 'm2a02' }],
          }),
      } as never,
      messages as never,
    ),
    new OfferChoicesTool(),
    new ChangeLocationTool(
      { chooseLocation: () => Promise.resolve() } as never,
      { of: () => Promise.resolve(salonFacts(uruchie)) } as never,
    ),
    new CallAdminTool(people),
    new OffTopicTool(messages as never),
  );
  const ending = await new DialogAnswerer(
    model,
    tools,
    messages as never,
    new ReplyVerifier(model),
    people,
  ).answer(
    {
      step: step({ dialogId: 'dialog', now: NOW }),
      guest: {
        phone: talk.isGuest ? null : '375291234567',
        client: talk.isGuest ? null : { id: 'client' },
        isLinked: false,
        isBanned: false,
        visits: { brandId: 'brand', clientId: 'client' },
      } as never,
      facts,
      bookings: talk.bookings ?? [],
      isPhoneAsked: false,
      asksInWords: asksInWords(talk.fresh),
      isForPerson: needsPerson(talk.fresh),
      isForSeveral: isForSeveral(talk.fresh),
      hasLookedUp: false,
    },
    {
      before: talk.before ?? [],
      fresh: talk.fresh,
      lastId: 'message',
      until: NOW,
      // Those of the server only: variants to say are never times or prices here.
      serverButtons: (talk.before ?? []).flatMap(({ buttons = [] }) => buttons),
    },
    total,
    AbortSignal.timeout(60_000),
  );
  await ending.act();
  return outcome;
}
