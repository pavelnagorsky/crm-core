import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { ClientBotChats } from '../../client-bot/services/client-bot-chats.service.js';
import { ClientToolAnswer } from '../interfaces/client-tool-answer.type.js';
import { ClientTool } from '../interfaces/client-tool.interface.js';
import { DialogContext } from '../interfaces/dialog-context.interface.js';
import { daysData, salonData } from '../rules/salon-data.js';
import { SalonFactsService } from '../services/salon-facts.service.js';

const input = z.object({
  name: z.string().describe('The name from other_locations.'),
});

@Injectable()
export class ChangeLocationTool implements ClientTool<typeof input> {
  readonly name = 'change_location';
  readonly description =
    'Goes on with another location of the salon and gives its data: services, prices, masters, hours. The refs of the previous one do not work there.';
  readonly input = input;

  constructor(
    private readonly chats: ClientBotChats,
    private readonly salons: SalonFactsService,
  ) {}

  async run(
    { name }: z.output<typeof input>,
    context: DialogContext,
  ): Promise<ClientToolAnswer> {
    const { step, facts } = context;
    const place = facts.others.find((other) => other.name === name);
    if (!place)
      return {
        forModel: `Такого филиала нет. Есть: ${facts.others.map((other) => other.name).join(', ') || 'только этот'}.`,
      };
    await this.chats.chooseLocation(step.chat.id, place.id);
    context.step = {
      ...step,
      chat: { ...step.chat, locationId: place.id },
    };
    context.facts = await this.salons.of(
      place,
      [facts.place, ...facts.others],
      step.now,
    );
    return {
      forModel: JSON.stringify({
        ...salonData(context.facts),
        ...daysData(context.facts, step.now),
      }),
    };
  }
}
