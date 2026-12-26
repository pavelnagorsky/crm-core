import { Module } from '@nestjs/common';
import { AiAllowanceModule } from '../ai-allowance/ai-allowance.module.js';
import { AiModel } from './ai-model.js';
import { OpenAiChatModel } from './openai-chat.model.js';

/** The language model behind an abstraction: the dialogues of the team and of the clients ask the same one. */
@Module({
  imports: [AiAllowanceModule],
  providers: [{ provide: AiModel, useClass: OpenAiChatModel }],
  exports: [AiModel],
})
export class AiModelModule {}
