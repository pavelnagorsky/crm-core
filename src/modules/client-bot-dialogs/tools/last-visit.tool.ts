import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { ClientVisitsReadService } from '../../bookings/services/read/client-visits-read.service.js';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import { phoneForLastVisitScreen } from '../rules/dialog-screens.js';
import { ClientToolAnswer } from '../interfaces/client-tool-answer.type.js';
import { ClientTool } from '../interfaces/client-tool.interface.js';
import { DialogContext } from '../interfaces/dialog-context.interface.js';

const input = z.object({});

/** Only what is needed to repeat it: no prices, no dates, no notes. */
@Injectable()
export class LastVisitTool implements ClientTool<typeof input> {
  readonly name = 'last_visit';
  readonly description =
    'The services and the master of the last visit of the client, only for «как в прошлый раз». Then call book_visit with them. Asks for the phone itself when it is not shared.';
  readonly input = input;

  constructor(
    private readonly visits: ClientVisitsReadService,
    private readonly messages: ClientBotMessages,
  ) {}

  async run(
    _: unknown,
    { step, guest, facts, isPhoneAsked }: DialogContext,
  ): Promise<ClientToolAnswer> {
    if (!guest.phone && !isPhoneAsked)
      return {
        ending: {
          isHeld: true,
          act: () =>
            this.messages.answer(step.chat.id, {
              screen: phoneForLastVisitScreen(),
              dialogId: step.dialogId,
            }),
        },
      };
    if (!guest.phone || !guest.client)
      return {
        forModel: guest.phone
          ? 'Прошлых визитов по этому номеру нет. Спросите, на что записать.'
          : 'Клиент не поделился номером, прошлый визит неизвестен. Спросите, на что записать.',
      };
    // By the card only: a booking opened by a link is not a proof of who they are.
    const { brandId, clientId } = guest.visits;
    const visit = await this.visits.lastCompleted(
      { brandId, clientId },
      facts.place.id,
    );
    const services = (visit?.items ?? []).flatMap(
      ({ serviceId }) =>
        facts.services.find(({ id }) => id === serviceId) ?? [],
    );
    if (!visit || !services.length)
      return {
        forModel:
          'Прошлого визита с услугами, которые есть сейчас, нет. Спросите, на что записать.',
      };
    const masters = visit.items.flatMap(
      ({ staffId }) => facts.masters.find(({ id }) => id === staffId) ?? [],
    );
    const unique = <T>(items: T[]) => [...new Set(items)];
    return {
      forModel: JSON.stringify({
        services: unique(services).map(({ ref, title }) => ({ ref, title })),
        masters: unique(masters).map(({ ref, name }) => ({ ref, name })),
      }),
    };
  }
}
