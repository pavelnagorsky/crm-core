import { Injectable } from '@nestjs/common';
import { Client } from '@prisma/client';
import { z } from 'zod';
import { auditActorFromToken } from '../../../audit/utils/audit-actor-from-token.js';
import { CLIENT_NOTES_LENGTH } from '../../../clients/constants/client-notes.constants.js';
import { ClientsService } from '../../../clients/services/clients.service.js';
import { withNote } from '../../../clients/rules/with-note.rules.js';
import { AiAction } from '../../enums/ai-action.enum.js';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import { ToolLocations } from '../../enums/tool-locations.enum.js';
import { clientText } from '../../format/client-text.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { ToolPreviewResult } from '../../interfaces/tool-preview.interface.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { ToolRunContext } from '../../interfaces/tool-run-context.interface.js';
import { CabinetLinks } from '../../services/cabinet-links.service.js';
import { actionPermissions } from '../../utils/tool-access.js';
import { toolRefusal, toolText } from '../../utils/tool-result.js';
import { clientLine, clientName } from '../insights/client-line.js';

const NOTE_LENGTH = 300;

const input = z.object({
  client_id: z
    .uuid()
    .describe('client_id from find_clients or a booking line.'),
  text: z
    .string()
    .trim()
    .min(1)
    .max(NOTE_LENGTH)
    .describe(
      'What to remember, in the words of the person: «Аллергия на гель-лак». It is added after the note the client has.',
    ),
});

type Input = z.infer<typeof input>;

/** PUT brands/:id/clients/:id with one more line of the note: what is written there stays. */
@Injectable()
export class AddClientNoteTool implements AssistantTool<Input> {
  readonly name = 'add_client_note';
  readonly description =
    'Add a line to the note of a client: an allergy, a wish, a habit. The note is seen by the team in the client card, never by the client. The text already there stays.';
  readonly input = input;
  readonly audience = ToolAudience.SALON;
  readonly kind = ToolKind.WRITE;
  readonly permissions = actionPermissions(AiAction.CLIENT_NOTES);
  /** Clients belong to the business. */
  readonly locations = ToolLocations.MANY;

  constructor(
    private readonly clients: ClientsService,
    private readonly links: CabinetLinks,
  ) {}

  async preview(input: Input, ctx: ToolRunContext): Promise<ToolPreviewResult> {
    const client = await this.clients.findInBrand(
      ctx.brandId!,
      input.client_id,
    );
    if (withNote(client.notes, input.text) === null)
      return { refusal: tooLong(client) };
    return {
      preview: {
        titles: {
          ask: 'Добавить заметку?',
          done: 'Заметка добавлена',
          notDone: 'Заметка не добавлена',
        },
        subject: clientName(client),
        when: null,
        changes: [],
        lines: client.notes?.trim()
          ? [`Уже записано: ${clientText(client.notes)}`, 'Добавим:']
          : [],
        quote: input.text,
        place: null,
        notice: 'Заметку видит только команда.',
        confirm: [{ label: 'Добавить', danger: false }],
        drop: 'Не добавлять',
        other: null,
      },
    };
  }

  async run(input: Input, ctx: ToolRunContext): Promise<ToolResult> {
    const brandId = ctx.brandId!;
    const client = await this.clients.addNote(
      brandId,
      input.client_id,
      input.text,
      auditActorFromToken(ctx.user, brandId),
    );
    if (!client)
      return tooLong(await this.clients.findInBrand(brandId, input.client_id));
    return toolText(
      [
        'Заметка добавлена.',
        clientLine({ ...client, phone: null }),
        `Вся заметка: ${clientText(client.notes ?? '')}.`,
        this.links.check(this.links.client(brandId, client.id)),
      ],
      { targetId: client.id },
    );
  }
}

const tooLong = (client: Client): ToolResult =>
  toolRefusal(
    `Заметка о клиенте уже почти полная: вместе получится больше ${CLIENT_NOTES_LENGTH} символов. Сократите её в карточке клиента в Klendo.`,
    'CLIENT_NOTE_TOO_LONG',
    `Сейчас: ${clientText(client.notes ?? '')}.`,
  );
