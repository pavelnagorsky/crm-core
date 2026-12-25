import { TelegramCardJobData } from './telegram-card-job-data.type.js';

export interface TelegramCardJob {
  data: TelegramCardJobData;
  startAfter?: Date;
}
