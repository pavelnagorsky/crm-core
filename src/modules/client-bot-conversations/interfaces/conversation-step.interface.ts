import { ConversationTimer } from '../enums/conversation-timer.enum.js';

export interface ConversationStep {
  timer: ConversationTimer;
  at: Date;
}
