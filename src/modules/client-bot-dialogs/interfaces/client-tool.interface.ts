import { z } from 'zod';
import { ClientToolAnswer } from './client-tool-answer.type.js';
import { DialogContext } from './dialog-context.interface.js';

export interface ClientTool<T extends z.ZodType = z.ZodType> {
  readonly name: string;
  readonly description: string;
  readonly input: T;
  run(input: z.output<T>, context: DialogContext): Promise<ClientToolAnswer>;
}
