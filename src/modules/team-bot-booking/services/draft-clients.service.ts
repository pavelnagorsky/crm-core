import { Injectable } from '@nestjs/common';
import { Client, TeamBookingDraft } from '@prisma/client';
import { phoneText } from '../../../shared/phone/phone-text.js';
import { ChatClientSearchService } from '../../clients/finder/services/chat-client-search.service.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { DraftClientDto } from '../dto/draft-client.dto.js';
import { DraftClientsStepDto } from '../dto/draft-clients-step.dto.js';
import { BookingDraftNotice } from '../enums/booking-draft-notice.enum.js';
import { ClientAnswer } from '../enums/client-answer.enum.js';
import { DraftContext } from '../interfaces/draft-context.interface.js';
import { DraftData } from '../interfaces/draft-data.type.js';
import { DraftExtras } from '../interfaces/draft-extras.interface.js';
import { knownClient, newClient, soughtName } from '../rules/draft-answers.js';
import { soughtNameOf } from '../rules/draft-step.js';
import { typedClient } from '../rules/typed-client.js';

/** The step «Клиент». */
@Injectable()
export class DraftClients {
  constructor(
    private readonly clients: ClientsService,
    private readonly search: ChatClientSearchService,
  ) {}

  /** What the typed text means for the draft (docs/telegram-bot-api.md, «Making a booking»). */
  async typed(
    draft: TeamBookingDraft,
    text: string,
    context: DraftContext,
  ): Promise<{ data: DraftData | null; extras: DraftExtras }> {
    const typed = typedClient(text);
    if (!typed)
      return {
        data: null,
        extras: { notice: BookingDraftNotice.NOT_UNDERSTOOD },
      };
    const awaits = awaitedOf(draft);
    if (typed.phone)
      return this.typedPhone(
        typed.phone,
        // The name looked for before the number; with a number already there it is of another person.
        typed.name ?? (draft.clientPhone ? null : soughtNameOf(draft)),
        context,
      );
    if (typed.name && awaits === ClientAnswer.NAME)
      return {
        data: newClient({ name: typed.name, phone: draft.clientPhone }),
        extras: {},
      };
    const query = typed.name ?? typed.tail!;
    const { clients, totalClients } = await this.find(query, context);
    if (typed.name)
      return clients.length
        ? {
            data: soughtName(draft, typed.name),
            extras: { clients: { found: clients, total: totalClients } },
          }
        : {
            data: newClient({ name: typed.name, phone: null }),
            extras: { notice: BookingDraftNotice.NOT_FOUND },
          };
    return {
      data: null,
      extras: clients.length
        ? { clients: { found: clients, total: totalClients } }
        : { notice: BookingDraftNotice.NOT_FOUND },
    };
  }

  /** Null: deleted, or joined with another one. */
  async chosen(
    { clientId }: TeamBookingDraft,
    { location }: DraftContext,
  ): Promise<Client | null> {
    return clientId
      ? this.clients.findForBooking(location.brandId, clientId)
      : null;
  }

  view(
    draft: TeamBookingDraft,
    { clients }: DraftExtras,
    unfinished: DraftClientsStepDto['unfinished'],
  ): DraftClientsStepDto {
    return {
      awaits: awaitedOf(draft),
      typedName: soughtNameOf(draft),
      typedPhone: draft.clientPhone && phoneText(draft.clientPhone),
      found: clients?.found ?? [],
      totalFound: clients?.total ?? 0,
      unfinished,
    };
  }

  /** A number of a client chooses them, another one is of a new client. */
  private async typedPhone(
    phone: string,
    name: string | null,
    context: DraftContext,
  ): Promise<{ data: DraftData; extras: DraftExtras }> {
    const { location, token } = context;
    await this.search.countSearch(location.brandId, phone, token);
    const client = await this.clients.findByPhoneForBooking(
      location.brandId,
      phone,
    );
    return {
      data: client
        ? knownClient(
            client.id,
            name && !isCalled(client, name) ? name : undefined,
          )
        : newClient({ name, phone }),
      extras: {},
    };
  }

  private find(query: string, { location, token, now }: DraftContext) {
    return this.search.find(location.brandId, query, token, now);
  }
}

export function clientView(
  draft: TeamBookingDraft,
  client: Client | null,
): DraftClientDto | null {
  if (client) return { id: client.id, name: clientName(client), isNew: false };
  if (draft.isAnonymous) return { id: null, name: null, isNew: false };
  return draft.isNewClient && draft.clientName && draft.clientPhone
    ? { id: null, name: draft.clientName, isNew: true }
    : null;
}

export const clientName = ({ firstName, lastName }: Client) =>
  `${firstName} ${lastName}`.trim() || 'Без имени';

function awaitedOf(draft: TeamBookingDraft): ClientAnswer {
  if (!draft.isNewClient) return ClientAnswer.ANY;
  if (!draft.clientName) return ClientAnswer.NAME;
  return draft.clientPhone ? ClientAnswer.ANY : ClientAnswer.PHONE;
}

/** Whether every typed word is in the name: «Анна» is «Анна Ковалёва». */
function isCalled(client: Client, name: string): boolean {
  const words = fold(clientName(client)).split(' ');
  return fold(name)
    .split(' ')
    .every((word) => words.includes(word));
}

const fold = (name: string) => name.toLowerCase().replaceAll('ё', 'е');
