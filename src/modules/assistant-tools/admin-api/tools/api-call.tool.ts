import { Injectable } from '@nestjs/common';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { BrandService } from '../../../brand/services/brand.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { ToolPreviewResult } from '../../interfaces/tool-preview.interface.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { ToolRunContext } from '../../interfaces/tool-run-context.interface.js';
import { toolError, toolRefusal, toolText } from '../../utils/tool-result.js';
import { API_CHANGE_MAX } from '../constants/admin-api-limits.js';
import { API_ADDRESS_INPUT } from '../constants/api-call-input.js';
import { AdminApiService } from '../services/admin-api.service.js';
import { ApiOperationCall } from '../interfaces/api-operation-call.interface.js';
import { ChangeRow, changeRows } from '../utils/change-rows.js';
import { recordName } from '../utils/record-name.js';

const input = z.object({
  method: z.enum(['POST', 'PUT', 'PATCH', 'DELETE']),
  ...API_ADDRESS_INPUT,
  body: z.unknown().optional().describe('JSON request body.'),
  purpose: z
    .string()
    .max(200)
    .optional()
    .describe('In Russian, one short line for the admin: what it does.'),
  shown: z
    .array(z.string())
    .optional()
    .describe('Never send it: the server remembers here what the card says.'),
});

type Input = z.infer<typeof input>;

interface PreparedChange {
  /** With the fields of a PUT the model left out. */
  call: ApiOperationCall;
  summary: string;
  /** What a person calls the record. */
  subject: string | null;
  ids: string[];
  changes: ChangeRow[];
  /** Everything sent is there already. */
  isSame: boolean;
  warnings: string[];
}

const NOTHING_TO_CHANGE = 'Менять нечего: там уже такие значения.';

/** Ids already said in words by the place. */
const PLACE_PARAMS = new Set(['brandId', 'locationId']);

@Injectable()
export class ApiCallTool implements AssistantTool<Input> {
  readonly name = 'api_call';
  readonly description =
    'Platform admin only. Changes something through one Klendo API operation as the admin, with all its permission and validation checks. Read api_describe of the operation first. Changes are real and written to the audit under the admin name. Sign-in, tokens, the admin account, access transfer, secrets, subscription payments and brand deletion are closed.';
  readonly input = input;
  readonly audience = ToolAudience.PLATFORM;
  readonly kind = ToolKind.WRITE;
  readonly permissions = [];

  constructor(
    private readonly api: AdminApiService,
    private readonly brandService: BrandService,
    private readonly locationService: LocationService,
  ) {}

  async run(
    call: Input,
    { user, idempotencyKey }: ToolRunContext,
  ): Promise<ToolResult> {
    const change = await this.prepare(call, user.sub);
    if ('refusal' in change) return change.refusal;
    // Others work with the same record: between the card and the press it may have changed.
    if (call.shown && !isDeepStrictEqual(call.shown, shownOf(change)))
      return toolRefusal(
        'Пока вы решали, эта запись изменилась. Напишите ещё раз, что сделать.',
        'API_RECORD_CHANGED',
      );
    if (change.isSame) return toolText(NOTHING_TO_CHANGE);
    return this.api.call(change.call, user.sub, idempotencyKey);
  }

  async preview(call: Input, ctx: ToolRunContext): Promise<ToolPreviewResult> {
    const change = await this.prepare(call, ctx.user.sub);
    if ('refusal' in change) return change;
    if (change.isSame) return { refusal: toolText(NOTHING_TO_CHANGE) };
    if (shownOf(change).join('').length > API_CHANGE_MAX)
      return {
        refusal: toolError(
          'Слишком много данных для одной карточки: человек их не проверит. Разбейте на части или назовите кабинет.',
          'API_CHANGE_TOO_BIG',
        ),
      };
    const isDelete = call.method === 'DELETE';
    return {
      preview: {
        titles: {
          ask: isDelete ? 'Удалить?' : 'Выполнить?',
          done: isDelete ? 'Удалено' : 'Выполнено',
          notDone: isDelete ? 'Не удалено' : 'Не выполнено',
        },
        subject: change.subject,
        when: null,
        changes: change.changes,
        lines: [
          `${change.summary}: ${call.method} ${call.path}`,
          ...change.ids,
          ...change.warnings,
        ],
        // The only words of the model on the card: signed, and next to what is really sent.
        quote: call.purpose ? `ИИ поясняет: ${call.purpose}` : null,
        place: await this.place(call.params),
        notice: null,
        confirm: [
          { label: isDelete ? 'Удалить' : 'Выполнить', danger: isDelete },
        ],
        drop: 'Не делать',
        other: null,
      },
      pinned: { shown: shownOf(change) },
    };
  }

  /** The checked call as it will be sent now, with what it changes. */
  private async prepare(
    call: Input,
    userId: string,
  ): Promise<PreparedChange | { refusal: ToolResult }> {
    const checked = this.api.check(call);
    if ('refusal' in checked) return checked;
    // POST adds something to the address, so what is there now says nothing.
    const current =
      call.method === 'POST' ? null : await this.api.current(call, userId);
    const whole = this.api.whole(checked.row, call, current);
    const { method, path, params, query, body } = call;
    const full = {
      method,
      path,
      params,
      query,
      body: whole ? whole.body : body,
    };
    const mismatch = this.api.mismatch(checked.row, full);
    if (mismatch) return { refusal: mismatch };
    const sent = sentFields(full);
    const changes = changeRows(sent, current);
    const ids = Object.entries(params ?? {})
      .filter(([name]) => !PLACE_PARAMS.has(name))
      .map(([name, value]) => `${name}: ${value}`);
    const namesRecord = this.api
      .recordIds(checked.row, params)
      .some(([name]) => !PLACE_PARAMS.has(name));
    const subject =
      recordName(current) ??
      (namesRecord ? await this.api.parentName(call, userId) : null);
    return {
      call: full,
      summary: checked.row.operation.summary ?? 'Операция',
      subject,
      ids,
      changes,
      isSame: Object.keys(sent).length > 0 && !changes.length,
      warnings: [
        method === 'PUT' &&
          !current &&
          'Запись сохраняется целиком, а что в ней сейчас, отсюда не видно. Сверьте с кабинетом.',
        whole?.atRisk.length &&
          `Могут стереться, их нет в запросе: ${whole.atRisk.join(', ')}.`,
        whole?.unseen.length &&
          `Не видно, что там сейчас, и может стереться: ${whole.unseen.join(', ')}.`,
        namesRecord &&
          !subject &&
          'Klendo не может показать, что это за запись. Сверьте id в кабинете.',
      ].filter((line): line is string => !!line),
    };
  }

  /** Whose data it is: by the ids of the path, not by the words of the model. */
  private async place({
    brandId,
    locationId,
  }: Record<string, string> = {}): Promise<string> {
    if (locationId) {
      const { name, brand } =
        await this.locationService.findWithBrand(locationId);
      return `${brand.name}, ${name}`;
    }
    if (brandId) return (await this.brandService.findById(brandId)).name;
    return 'Вся платформа Klendo';
  }
}

/** What the person decides by: a press does nothing when any of it is different by then. */
const shownOf = ({ subject, changes, warnings }: PreparedChange): string[] => [
  subject ?? '',
  ...changes.map(({ label, value }) => `${label}: ${value}`),
  ...warnings,
];

function sentFields({
  query,
  body,
}: ApiOperationCall): Record<string, unknown> {
  if (body === undefined || body === null) return { ...query };
  return typeof body === 'object' && !Array.isArray(body)
    ? { ...query, ...body }
    : { ...query, body };
}
