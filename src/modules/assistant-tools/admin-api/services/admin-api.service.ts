import { Injectable } from '@nestjs/common';
import { SchemaObject } from '@nestjs/swagger';
import { TOOL_ERROR_MESSAGES } from '../../constants/tool-error-messages.js';
import regularExpressions from '../../../../shared/regular-expressions.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { toolError, toolRefusal, toolText } from '../../utils/tool-result.js';
import {
  API_ANSWER_MAX,
  API_BODY_DEPTH,
  API_NOTICE_MAX,
} from '../constants/admin-api-limits.js';
import { KEEPS_OMITTED } from '../constants/keeps-omitted.js';
import { ApiCallResponse } from '../interfaces/api-call-response.interface.js';
import { ApiOperationCall } from '../interfaces/api-operation-call.interface.js';
import { ApiOperation } from '../interfaces/api-operation.interface.js';
import { apiQuery } from '../utils/api-query.js';
import { blockedOperation } from '../utils/blocked-operation.js';
import { bodyMistakes } from '../utils/body-mistakes.js';
import { buildApiPath } from '../utils/build-api-path.js';
import { recordName } from '../utils/record-name.js';
import { KeptBody, keepUnsent } from '../utils/keep-unsent.js';
import { AdminApiClient } from './admin-api-client.service.js';
import { OpenApiOperationsService } from './openapi-operations.service.js';

/** What the API wraps every JSON answer in. */
interface Envelope {
  isSuccess: boolean;
  responseCode?: string;
  responseMessage?: string;
  responseValue?: unknown;
}

interface CheckedOperation {
  row: ApiOperation;
  /** Real path with the checked params. */
  path: string;
}

/** Operations of the API for the platform admin's AI agent: what may be called, the call itself and its answer in words. */
@Injectable()
export class AdminApiService {
  constructor(
    private readonly operations: OpenApiOperationsService,
    private readonly client: AdminApiClient,
  ) {}

  /** The operation exists, is open to an agent and its path is right. */
  check(
    call: ApiOperationCall,
  ): CheckedOperation | { refusal: ToolResult; why: string } {
    const row = this.operations.find(call.method, call.path);
    if (!row)
      return {
        refusal: toolError(
          'Такой операции нет в API. Найдите её через api_search.',
          'API_UNKNOWN_OPERATION',
        ),
        why: 'unknown',
      };
    const closed = blockedOperation(call.method, call.path);
    if (closed)
      return { refusal: closedRefusal(closed.reason), why: 'blocked' };
    const built = buildApiPath(
      call.path,
      call.params ?? {},
      this.operations.parameters(row),
    );
    if ('error' in built)
      return {
        refusal: toolError(`${built.error}.`, 'API_BAD_PARAMS'),
        why: 'bad params',
      };
    const closedPath = blockedOperation(call.method, built.path);
    if (closedPath)
      return {
        refusal: closedRefusal(closedPath.reason),
        why: 'blocked path',
      };
    return { row, path: built.path };
  }

  /**
   * The query and the body do not fit the schema. The API drops unknown fields silently: a misspelled change would look
   * done, a misspelled filter would look applied.
   */
  mismatch(row: ApiOperation, call: ApiOperationCall): ToolResult | null {
    const mistakes = this.mistakes(row, call);
    return mistakes.length
      ? toolError(
          `Запрос не подходит под схему: ${mistakes.join('; ')}. Схему покажет api_describe.`,
          'API_BAD_BODY',
        )
      : null;
  }

  /** Params that name a record; the rest pick one of a fixed list (`role`, `feature`). */
  recordIds(
    row: ApiOperation,
    params: Record<string, string> = {},
  ): [string, string][] {
    const fixed = this.operations
      .parameters(row)
      .filter(({ schema }) => schema && 'enum' in schema)
      .map(({ name }) => name);
    return Object.entries(params).filter(([name]) => !fixed.includes(name));
  }

  private mistakes(
    row: ApiOperation,
    { query = {}, body }: ApiOperationCall,
  ): string[] {
    const declared = this.operations
      .parameters(row)
      .filter((parameter) => parameter.in === 'query');
    const names = declared.map(({ name }) => name);
    const content = this.bodyContent(row);
    const schema = content?.['application/json']?.schema;
    return [
      ...Object.keys(query)
        .filter((name) => !names.includes(name))
        .map((name) => `query.${name}: такого параметра нет`),
      ...declared
        .filter(
          ({ name, required, schema }) =>
            required &&
            query[name] === undefined &&
            // The API fills the default itself: `page` of every list.
            (schema as SchemaObject | undefined)?.default === undefined,
        )
        .map(({ name }) => `query.${name}: не указан`),
      ...(content && !schema
        ? ['операция принимает файл, это делается только в кабинете']
        : []),
      ...(schema ? bodyMistakes(schema, body ?? {}, 'body') : []),
      ...(!content && body !== undefined
        ? ['body: у операции нет тела запроса']
        : []),
    ];
  }

  /** Of a PUT: the call with the fields the model left out, see `keepUnsent`. */
  whole(
    row: ApiOperation,
    call: ApiOperationCall,
    current: Record<string, unknown> | null,
  ): KeptBody | null {
    const schema = this.bodyContent(row)?.['application/json']?.schema;
    const sent = call.body ?? {};
    if (call.method !== 'PUT' || !current || !schema) return null;
    if (typeof sent !== 'object' || Array.isArray(sent)) return null;
    return keepUnsent(
      schema,
      sent as Record<string, unknown>,
      current,
      KEEPS_OMITTED[row.template],
    );
  }

  private bodyContent(
    row: ApiOperation,
  ): Record<string, { schema?: SchemaObject }> | undefined {
    const body = this.operations.resolve(
      row.operation.requestBody,
      API_BODY_DEPTH,
    ) as { content?: Record<string, { schema?: SchemaObject }> } | undefined;
    return body?.content;
  }

  /** `idempotencyKey`: of the pressed card, so a repeat of the press does not do it twice. */
  async call(
    call: ApiOperationCall,
    userId: string,
    idempotencyKey?: string,
  ): Promise<ToolResult> {
    const details = (status: string) =>
      `${call.method} ${call.path} ${JSON.stringify(call.params ?? {})} -> ${status}`.slice(
        0,
        500,
      );
    const checked = this.check(call);
    if ('refusal' in checked)
      return { ...checked.refusal, details: details(checked.why) };
    const response = await this.client.send({
      method: call.method,
      path: checked.path,
      query: apiQuery(call.query),
      body: call.body,
      userId,
      idempotencyKey,
    });
    const text = `Статус ${response.status}.\n${answerText(response)}`;
    return {
      ...(response.status < 400
        ? {
            ...toolText(text),
            ...(call.method !== 'GET' && { notice: shortAnswer(response) }),
          }
        : {
            ...toolError(text, `HTTP_${response.status}`),
            forPerson: refusalForPerson(response),
          }),
      details: details(String(response.status)),
    };
  }

  /**
   * The name of the record an operation inside it is about: `/clients/{clientId}/block` has nothing to read itself, the
   * client is at `/clients/{clientId}`, maybe with another name of the param.
   */
  async parentName(
    { method, path, params = {} }: ApiOperationCall,
    userId: string,
  ): Promise<string | null> {
    const record = path.slice(0, path.lastIndexOf('}') + 1);
    // For anything but a POST this address was read already.
    if (record === path && method !== 'POST') return null;
    const readable = this.operations.findSameShape('GET', record);
    if (!readable) return null;
    const values = paramNames(record).map((name) => params[name]);
    return recordName(
      await this.current(
        {
          method: 'GET',
          path: readable.template,
          params: Object.fromEntries(
            paramNames(readable.template).map((name, i) => [name, values[i]]),
          ),
        },
        userId,
      ),
    );
  }

  /** What the same address holds now; null when it cannot be read. */
  async current(
    { path, params }: ApiOperationCall,
    userId: string,
  ): Promise<Record<string, unknown> | null> {
    const checked = this.check({ method: 'GET', path, params });
    if ('refusal' in checked) return null;
    const response = await this.client.send({
      method: 'GET',
      path: checked.path,
      query: apiQuery(),
      userId,
    });
    const value =
      response.status < 400 ? envelope(response)?.responseValue : null;
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  }
}

const paramNames = (template: string): string[] =>
  [...template.matchAll(regularExpressions.pathParam)].map(([, name]) => name);

const closedRefusal = (reason: string) =>
  toolRefusal(
    `Эта операция закрыта для ИИ: ${reason}. Её можно выполнить только в кабинете.`,
    'API_BLOCKED',
  );

function envelope({ json }: ApiCallResponse): Envelope | null {
  return json && typeof json === 'object' && 'isSuccess' in json
    ? (json as Envelope)
    : null;
}

function answerText(response: ApiCallResponse): string {
  if (response.json === null)
    return response.size
      ? `Файл: ${response.contentType || 'без типа'}, ${response.size} байт. Содержимое ИИ-агенту не передаётся.`
      : 'Пустой ответ.';
  const body = envelope(response);
  const value = !body
    ? response.json
    : body.isSuccess
      ? body.responseValue
      : {
          code: body.responseCode,
          message: body.responseMessage,
          payload: body.responseValue,
        };
  const text = JSON.stringify(value ?? null, withoutSignedLinks);
  return text.length > API_ANSWER_MAX
    ? `${text.slice(0, API_ANSWER_MAX)}\n[Ответ обрезан: ${text.length} символов, показано ${API_ANSWER_MAX}. Сузьте запрос: страница, фильтры.]`
    : text;
}

/** A link to a private file opens it for anyone who has it. */
function withoutSignedLinks(this: object, key: string, value: unknown) {
  return key === 'url' && 'urlExpiresAt' in this ? undefined : value;
}

/** «count: 12, dryRun: true»: small enough to read under the button, and the only answer of a change the dialogue keeps. */
function shortAnswer(response: ApiCallResponse): string | undefined {
  const value = envelope(response)?.responseValue;
  if (!value || typeof value !== 'object') return undefined;
  const fields = Object.entries(value);
  const text = fields.map(([name, field]) => `${name}: ${field}`).join(', ');
  return fields.length > 0 &&
    fields.every(([, field]) => field === null || typeof field !== 'object') &&
    text.length <= API_NOTICE_MAX
    ? text
    : undefined;
}

/** Under the button of the admin: Russian words when there are some, otherwise what the API said. */
function refusalForPerson(response: ApiCallResponse): string {
  if (response.status >= 500)
    return 'Klendo не смог это сделать. Проверьте в кабинете, что сохранилось.';
  const body = envelope(response);
  const known = body?.responseCode
    ? TOOL_ERROR_MESSAGES[body.responseCode]
    : undefined;
  if (known && typeof known === 'object') return known.text;
  const said = [body?.responseCode, body?.responseMessage].filter(Boolean);
  return `Klendo отказал: ${said.join(', ') || `статус ${response.status}`}.`;
}
