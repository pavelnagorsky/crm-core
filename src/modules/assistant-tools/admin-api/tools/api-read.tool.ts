import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { ToolRunContext } from '../../interfaces/tool-run-context.interface.js';
import { API_ADDRESS_INPUT } from '../constants/api-call-input.js';
import { AdminApiService } from '../services/admin-api.service.js';

const input = z.object(API_ADDRESS_INPUT);

type Input = z.infer<typeof input>;

@Injectable()
export class ApiReadTool implements AssistantTool<Input> {
  readonly name = 'api_read';
  readonly description =
    'Platform admin only. Reads one GET operation of the Klendo API as the admin and returns the status and the answer. Any brand and location. Ask for small pages and use filters: a long answer is cut.';
  readonly input = input;
  readonly audience = ToolAudience.PLATFORM;
  readonly kind = ToolKind.READ;
  readonly permissions = [];

  constructor(private readonly api: AdminApiService) {}

  async run(call: Input, { user }: ToolRunContext): Promise<ToolResult> {
    const read = { ...call, method: 'GET' };
    const checked = this.api.check(read);
    const mismatch =
      'refusal' in checked ? null : this.api.mismatch(checked.row, read);
    return mismatch ?? this.api.call(read, user.sub);
  }
}
