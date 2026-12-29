import { AiToolSpec } from '../../ai-model/interfaces/ai-model.interface.js';
import { textStart } from '../../../shared/utils/text-start.js';

const FIELD = 'rest_of_request';
export const REST_LENGTH = 100;

/** An action of the dialogue also takes what is left of the request; the tool itself never sees it. */
export const withRest = (spec: AiToolSpec): AiToolSpec => ({
  ...spec,
  parameters: {
    ...spec.parameters,
    properties: {
      ...(spec.parameters.properties as object | undefined),
      [FIELD]: {
        type: 'string',
        description:
          'Only when the person asked for several things at once: the others, not done yet, in their words, up to 100 characters: «отменить Ольгу на 15:00». They become the next button.',
      },
    },
  },
});

export function takeRest(rawInput: unknown): {
  input: unknown;
  rest: string | null;
} {
  if (!rawInput || typeof rawInput !== 'object' || !(FIELD in rawInput))
    return { input: rawInput, rest: null };
  const { [FIELD]: said, ...input } = rawInput as Record<string, unknown>;
  const rest = typeof said === 'string' ? said.trim() : '';
  return { input, rest: rest ? textStart(rest, REST_LENGTH) : null };
}
