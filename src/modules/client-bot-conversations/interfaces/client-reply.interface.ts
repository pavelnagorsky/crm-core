import { ClientQuestionCard } from '../../telegram/interfaces/client-question-card.interface.js';
import { ClientReplyStatus } from '../enums/client-reply-status.enum.js';

export interface ClientReply {
  status: ClientReplyStatus;
  card: ClientQuestionCard | null;
}
