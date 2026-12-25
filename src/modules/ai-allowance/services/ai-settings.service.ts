import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IAiConfig } from '../../../config/interfaces/ai-config.interface.js';

/** The service of the AI; without a key or a model the AI is off everywhere. */
@Injectable()
export class AiSettings {
  readonly config: Required<IAiConfig> | null;

  constructor(config: ConfigService) {
    const { baseUrl, apiKey, model } =
      config.get<IAiConfig>('ai') ?? ({} as Partial<IAiConfig>);
    this.config =
      baseUrl && apiKey && model ? { baseUrl, apiKey, model } : null;
  }

  get enabled(): boolean {
    return this.config !== null;
  }
}
