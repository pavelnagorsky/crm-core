import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { ClientConversations } from '../../client-bot-conversations/services/client-conversations.service.js';
import { LISTED_SERVICES } from '../constants/dialog-limits.constants.js';
import { ClientToolAnswer } from '../interfaces/client-tool-answer.type.js';
import { ClientTool } from '../interfaces/client-tool.interface.js';
import { DialogContext } from '../interfaces/dialog-context.interface.js';
import { SalonFacts } from '../interfaces/salon-facts.interface.js';
import { CALL_ADMIN, say } from './beside.js';

const input = z.object({
  because: z
    .enum(['person', 'no_data'])
    .describe(
      'no_data: a question about the salon the data does not answer; person: everything else.',
    ),
  say,
});

@Injectable()
export class CallAdminTool implements ClientTool<typeof input> {
  readonly name = CALL_ADMIN;
  readonly description =
    'Passes the question of the client to a person of the salon and tells the client so. Ends the answer.';
  readonly input = input;

  constructor(private readonly conversations: ClientConversations) {}

  run(
    { because }: z.output<typeof input>,
    context: DialogContext,
  ): Promise<ClientToolAnswer> {
    // What the salon has written itself is easily overlooked, and a person would only read it aloud.
    if (because === 'no_data' && !context.hasLookedUp) {
      context.hasLookedUp = true;
      return Promise.resolve({ forModel: lookAgain(context.facts) });
    }
    const { step } = context;
    return Promise.resolve({
      ending: { isPassedOn: true, act: () => this.conversations.ask(step) },
    });
  }
}

function lookAgain({ about, place, promotions, services }: SalonFacts): string {
  return JSON.stringify({
    look_again:
      'Вопрос ещё не передан. Если ответ есть здесь, ответь клиенту словами. Если нет, вызови call_admin ещё раз, а то, что известно, положи в say.',
    about,
    address: place.address,
    map: place.mapUrl,
    phone: place.phone,
    promotions,
    services: services
      .slice(0, LISTED_SERVICES)
      .map(({ title, description }) => ({ title, description })),
  });
}
