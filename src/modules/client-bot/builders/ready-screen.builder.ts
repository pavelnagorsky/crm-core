import { Injectable } from '@nestjs/common';
import { ClientBotMessage } from '@prisma/client';
import { ClientBotMessageKind } from '../enums/client-bot-message-kind.enum.js';
import { ClientBotScreenBuilder } from '../interfaces/client-bot-screen-builder.interface.js';
import { ClientScreen } from '../interfaces/client-screen.interface.js';
import { ClientBotRegistry } from '../services/client-bot-registry.service.js';

/** An answer to a step of a person: it goes at once, so its words are made with it. */
@Injectable()
export class ReadyScreenBuilder implements ClientBotScreenBuilder {
  readonly kinds = [
    ClientBotMessageKind.ANSWER,
    ClientBotMessageKind.PASSED_ON,
  ];

  constructor(registry: ClientBotRegistry) {
    registry.addBuilder(this);
  }

  build({ payload }: ClientBotMessage): Promise<ClientScreen> {
    return Promise.resolve(
      (payload as unknown as { screen: ClientScreen }).screen,
    );
  }
}
