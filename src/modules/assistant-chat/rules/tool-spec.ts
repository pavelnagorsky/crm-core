import { z } from 'zod';
import { AssistantTool } from '../../assistant-tools/interfaces/assistant-tool.interface.js';
import { AiToolSpec } from '../interfaces/ai-model.interface.js';

/** The tool as the model sees it. Every step pays for the list, so what says nothing to the model is left out. */
export function toolSpec({
  name,
  description,
  input,
}: Pick<AssistantTool, 'name' | 'description' | 'input'>): AiToolSpec {
  const { $schema: _, ...parameters } = z.toJSONSchema(input, {
    io: 'input',
    unrepresentable: 'any',
    // The format already says it; the pattern of an id is 150 characters.
    override: ({ jsonSchema }) => {
      if (jsonSchema.format === 'uuid') delete jsonSchema.pattern;
    },
  });
  return { name, description, parameters };
}
