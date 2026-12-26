import { Injectable } from '@nestjs/common';
import { ClientAiAllowanceService } from '../../ai-allowance/services/client-ai-allowance.service.js';
import { ClientBotDialogsSource } from '../../client-bot/interfaces/client-bot-dialogs-source.interface.js';
import { ClientBotRegistry } from '../../client-bot/services/client-bot-registry.service.js';
import { ClientBotSettingsService } from '../../client-bot/services/client-bot-settings.service.js';
import { DialogSessions } from './dialog-sessions.service.js';
import { DialogIntake } from './dialog-intake.service.js';

/** What the other modules of the bots know of the AI. */
@Injectable()
export class DialogsSource implements ClientBotDialogsSource {
  constructor(
    private readonly settings: ClientBotSettingsService,
    private readonly allowance: ClientAiAllowanceService,
    private readonly dialogs: DialogSessions,
    private readonly intake: DialogIntake,
    registry: ClientBotRegistry,
  ) {
    registry.setDialogs(this);
  }

  async accepts(
    brandId: string,
    { isGuest, isTest }: { isGuest: boolean; isTest: boolean },
  ): Promise<boolean> {
    const { aiEnabled, guestCapOff } = await this.settings.of(brandId);
    if (!aiEnabled || isTest) return aiEnabled;
    return !(await this.allowance.clientAccess(brandId, {
      isGuest,
      guestCapOff,
    }));
  }

  async isLive(chatId: string, now: Date): Promise<boolean> {
    return (await this.dialogs.live(chatId, now)) !== null;
  }

  noteBooked(chatId: string): Promise<void> {
    return this.dialogs.noteBooked(chatId);
  }

  resume(chatId: string): Promise<boolean> {
    return this.intake.resume(chatId);
  }
}
