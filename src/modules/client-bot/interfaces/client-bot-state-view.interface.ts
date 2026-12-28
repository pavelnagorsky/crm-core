import { ClientBot } from '@prisma/client';
import { ClientBotMissing } from '../enums/client-bot-missing.enum.js';
import { ClientBotSettingsView } from './client-bot-settings-view.interface.js';

/** The section «Бот в Telegram»; null: this server has no bots of salons. */
export interface ClientBotStateView {
  bots: ClientBot[];
  settings: ClientBotSettingsView;
  missing: ClientBotMissing[];
}
