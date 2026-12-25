import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { toolError, toolText } from '../../utils/tool-result.js';
import { API_DESCRIBE_DEPTH } from '../constants/admin-api-limits.js';
import { OpenApiOperationsService } from '../services/openapi-operations.service.js';
import { blockedOperation } from '../utils/blocked-operation.js';

const input = z.object({
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
  path: z
    .string()
    .max(300)
    .describe(
      'Path template exactly as api_search returned it, e.g. /brands/{brandId}/locations.',
    ),
});

@Injectable()
export class ApiDescribeTool implements AssistantTool<z.infer<typeof input>> {
  readonly name = 'api_describe';
  readonly description =
    'Platform admin only. Parameters, request body and response of one Klendo API operation, with schema references opened two levels deep.';
  readonly input = input;
  readonly audience = ToolAudience.PLATFORM;
  readonly kind = ToolKind.READ;
  readonly permissions = [];

  constructor(private readonly operations: OpenApiOperationsService) {}

  async run({ method, path }: z.infer<typeof input>): Promise<ToolResult> {
    const row = this.operations.find(method, path);
    if (!row)
      return toolError(
        'Такой операции нет в API. Найдите её через api_search.',
        'API_UNKNOWN_OPERATION',
      );
    const operation = row.operation;
    const responses = Object.fromEntries(
      Object.entries(operation.responses ?? {})
        .filter(([status]) => status.startsWith('2'))
        .map(([status, value]) => [
          status,
          this.operations.resolve(value, API_DESCRIBE_DEPTH),
        ]),
    );
    const blocked = blockedOperation(method, path);
    return toolText([
      `${method} ${path}`,
      operation.summary,
      operation.description,
      blocked && `Закрыто для ИИ-агента: ${blocked.reason}.`,
      `Параметры: ${JSON.stringify(
        // A header is sent by the client itself.
        this.operations
          .parameters(row)
          .filter((parameter) => parameter.in !== 'header')
          .map((parameter) => ({
            name: parameter.name,
            in: parameter.in,
            required: parameter.required ?? false,
            schema: parameter.schema,
            description: parameter.description,
          })),
      )}`,
      operation.requestBody &&
        `Тело: ${JSON.stringify(this.operations.resolve(operation.requestBody, API_DESCRIBE_DEPTH))}`,
      `Ответ: ${JSON.stringify(responses)}`,
      'Ответы обёрнуты: { isSuccess, responseCode, responseMessage, responseValue }. api_read и api_call возвращают responseValue.',
    ]);
  }
}
