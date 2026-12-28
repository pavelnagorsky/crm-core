import { Injectable } from '@nestjs/common';
import { ClientBotMessage } from '@prisma/client';
import { ClientBotScreenBuilder } from '../../client-bot/interfaces/client-bot-screen-builder.interface.js';
import { ClientScreen } from '../../client-bot/interfaces/client-screen.interface.js';
import { ClientBotPhotos } from '../../client-bot/services/client-bot-photos.service.js';
import { ClientBotRegistry } from '../../client-bot/services/client-bot-registry.service.js';
import { STAFF_ANSWER_KIND } from '../constants/conversation.constants.js';
import { staffAnswerScreen } from '../rules/client-words.js';
import { staffLines } from '../rules/dialog-message.js';

@Injectable()
export class StaffAnswerBuilder implements ClientBotScreenBuilder {
  readonly kinds = [STAFF_ANSWER_KIND];
  readonly tellsFailure = true;

  constructor(
    private readonly photos: ClientBotPhotos,
    registry: ClientBotRegistry,
  ) {
    registry.addBuilder(this);
  }

  async build(message: ClientBotMessage): Promise<ClientScreen> {
    const { photoKey } = message;
    return staffAnswerScreen(
      staffLines(message),
      photoKey && (await this.photos.url(photoKey)),
    );
  }
}
