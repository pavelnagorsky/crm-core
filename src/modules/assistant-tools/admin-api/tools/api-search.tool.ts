import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { toolText } from '../../utils/tool-result.js';
import { API_SEARCH_LIMIT } from '../constants/admin-api-limits.js';
import { OpenApiOperationsService } from '../services/openapi-operations.service.js';
import { blockedOperation } from '../utils/blocked-operation.js';

const input = z.object({
  query: z
    .string()
    .min(2)
    .max(200)
    .describe(
      'Words to look for in paths, summaries, descriptions and tags, e.g. "subscription plan".',
    ),
});

@Injectable()
export class ApiSearchTool implements AssistantTool<z.infer<typeof input>> {
  readonly name = 'api_search';
  readonly description =
    'Platform admin only. Finds Klendo API operations by words (path, summary, description, tags). Returns up to 10 matches: method, path template, summary. Then call api_describe for one of them.';
  readonly input = input;
  readonly audience = ToolAudience.PLATFORM;
  readonly kind = ToolKind.READ;
  readonly permissions = [];

  constructor(private readonly operations: OpenApiOperationsService) {}

  async run({ query }: z.infer<typeof input>): Promise<ToolResult> {
    const found = this.operations.search(query, API_SEARCH_LIMIT);
    if (!found.length)
      return toolText(
        'Ничего не нашлось. Попробуйте другие слова, по-английски: так написаны описания API.',
      );
    return toolText(
      found.map((row) => {
        const closed = blockedOperation(row.method, row.template)
          ? ' (закрыто для ИИ-агента)'
          : '';
        const summary = row.operation.summary
          ? ` - ${row.operation.summary}`
          : '';
        return `${row.method} ${row.template}${summary}${closed}`;
      }),
    );
  }
}
