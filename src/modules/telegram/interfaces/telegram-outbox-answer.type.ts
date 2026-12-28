import { TelegramOutboxStatus } from '../enums/telegram-outbox-status.enum.js';
import { SendAnswer } from './send-answer.type.js';

export type TelegramOutboxAnswer = SendAnswer<typeof TelegramOutboxStatus>;
