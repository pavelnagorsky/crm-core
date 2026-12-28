import { SendAnswer } from '../../telegram/interfaces/send-answer.type.js';
import { ClientBotSendStatus } from '../enums/client-bot-send-status.enum.js';

export type ClientBotSendAnswer = SendAnswer<typeof ClientBotSendStatus>;
