import {
  AiCompletion,
  AiCompletionInput,
} from '../interfaces/ai-model.interface.js';

/** One step of a language model. The dialogue knows only this, so the service behind it may change. */
export abstract class AiModel {
  abstract readonly name: string;
  abstract complete(input: AiCompletionInput): Promise<AiCompletion>;
}

/** The service refused before it wrote anything or was never reached: nothing is paid for. */
export class AiRefusal extends Error {}
