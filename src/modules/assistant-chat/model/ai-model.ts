import {
  AiCompletion,
  AiCompletionInput,
} from '../interfaces/ai-model.interface.js';

/** One step of a language model. The dialogue knows only this, so the service behind it may change. */
export abstract class AiModel {
  abstract readonly name: string;
  abstract complete(input: AiCompletionInput): Promise<AiCompletion>;
}
