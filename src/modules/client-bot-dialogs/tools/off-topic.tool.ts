import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import { ClientToolAnswer } from '../interfaces/client-tool-answer.type.js';
import { ClientTool } from '../interfaces/client-tool.interface.js';
import { DialogContext } from '../interfaces/dialog-context.interface.js';
import { offTopicScreen } from '../rules/dialog-screens.js';

const input = z.object({});

/** The words are of the server: the model says nothing about foreign topics. */
@Injectable()
export class OffTopicTool implements ClientTool<typeof input> {
  readonly name = 'off_topic';
  readonly description =
    'The request is not about this salon. The client is told what the bot helps with. Ends the answer.';
  readonly input = input;

  constructor(private readonly messages: ClientBotMessages) {}

  run(_: unknown, { step }: DialogContext): Promise<ClientToolAnswer> {
    return Promise.resolve({
      ending: {
        isOffTopic: true,
        act: () =>
          this.messages.answer(step.chat.id, {
            screen: offTopicScreen(),
            dialogId: step.dialogId,
          }),
      },
    });
  }
}
