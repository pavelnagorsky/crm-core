import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { ToolRunContext } from '../../interfaces/tool-run-context.interface.js';
import { toolError, toolText } from '../../utils/tool-result.js';
import { API_ANSWER_MAX } from '../constants/admin-api-limits.js';
import { ApiCallResponse } from '../interfaces/api-call-response.interface.js';
import { AdminApiClient } from '../services/admin-api-client.service.js';
import { OpenApiOperationsService } from '../services/openapi-operations.service.js';
import { apiQuery } from '../utils/api-query.js';
import { blockedOperation } from '../utils/blocked-operation.js';
import { buildApiPath } from '../utils/build-api-path.js';

const scalar = z.union([z.string(), z.number(), z.boolean()]);

const input = z.object({
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
  path: z
    .string()
    .max(300)
    .describe(
      'Path template exactly as api_search returned it, with {placeholders}; values go to params.',
    ),
  params: z
    .record(z.string(), z.string())
    .optional()
    .describe('Values of the path placeholders, e.g. {"brandId": "..."}.'),
  query: z.record(z.string(), z.union([scalar, z.array(scalar)])).optional(),
  body: z.unknown().optional().describe('JSON request body.'),
});

type Input = z.infer<typeof input>;

@Injectable()
export class ApiCallTool implements AssistantTool<Input> {
  readonly name = 'api_call';
  readonly description =
    'Platform admin only. Calls one Klendo API operation as the admin, through all its permission and validation checks, and returns the status and the answer. Changes are real and written to the audit under the admin name: ask the person before any change. Sign-in, tokens, the admin account, access transfer, secrets, subscription payments and brand deletion are closed.';
  readonly input = input;
  readonly audience = ToolAudience.PLATFORM;
  readonly kind = ToolKind.WRITE;
  readonly permissions = [];

  constructor(
    private readonly operations: OpenApiOperationsService,
    private readonly client: AdminApiClient,
  ) {}

  async run(call: Input, ctx: ToolRunContext): Promise<ToolResult> {
    const params = call.params ?? {};
    const details = (status: string) =>
      `${call.method} ${call.path} ${JSON.stringify(params)} -> ${status}`.slice(
        0,
        500,
      );

    const row = this.operations.find(call.method, call.path);
    if (!row)
      return {
        ...toolError(
          'Такой операции нет в API. Найдите её через api_search.',
          'API_UNKNOWN_OPERATION',
        ),
        details: details('unknown'),
      };
    const closed = blockedOperation(call.method, call.path);
    if (closed)
      return {
        ...toolError(
          `Эта операция закрыта для ИИ-агента: ${closed.reason}. Её можно выполнить только в кабинете.`,
          'API_BLOCKED',
        ),
        details: details('blocked'),
      };

    const built = buildApiPath(
      call.path,
      params,
      this.operations.parameters(row),
    );
    if ('error' in built)
      return {
        ...toolError(`${built.error}.`, 'API_BAD_PARAMS'),
        details: details('bad params'),
      };
    if (blockedOperation(call.method, built.path))
      return {
        ...toolError(
          'Эта операция закрыта для ИИ-агента. Её можно выполнить только в кабинете.',
          'API_BLOCKED',
        ),
        details: details('blocked path'),
      };

    const response = await this.client.send({
      method: call.method,
      path: built.path,
      query: apiQuery(call.query),
      body: call.body,
      userId: ctx.user.sub,
    });
    const text = `Статус ${response.status}.\n${this.answer(response)}`;
    const ok = response.status < 400;
    return ok
      ? toolText(text, { details: details(String(response.status)) })
      : {
          ...toolError(text, `HTTP_${response.status}`),
          details: details(String(response.status)),
        };
  }

  private answer(response: ApiCallResponse): string {
    if (response.json === null)
      return response.size
        ? `Файл: ${response.contentType || 'без типа'}, ${response.size} байт. Содержимое ИИ-агенту не передаётся.`
        : 'Пустой ответ.';
    const body = response.json as {
      isSuccess?: boolean;
      responseCode?: string;
      responseMessage?: string;
      responseValue?: unknown;
    };
    const value =
      body && typeof body === 'object' && 'isSuccess' in body
        ? body.isSuccess
          ? body.responseValue
          : {
              code: body.responseCode,
              message: body.responseMessage,
              payload: body.responseValue,
            }
        : body;
    const text = JSON.stringify(value ?? null);
    return text.length > API_ANSWER_MAX
      ? `${text.slice(0, API_ANSWER_MAX)}\n[Ответ обрезан: ${text.length} символов, показано ${API_ANSWER_MAX}. Сузьте запрос: страница, фильтры.]`
      : text;
  }
}
