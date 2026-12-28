import { AiDaySpending } from '../../ai-allowance/interfaces/ai-day-spending.interface.js';
import { AssistantHealthSnapshot } from '../../assistant-chat/interfaces/assistant-health-snapshot.interface.js';
import { SalonSmsSnapshot } from '../../client-notifications/interfaces/salon-sms-snapshot.interface.js';
import { EmailHealthSnapshot } from '../../notifications/interfaces/email-health-snapshot.interface.js';
import { PhoneCodeSnapshot } from '../../phone-verification/directory/interfaces/phone-code-snapshot.interface.js';

/** What the services of Klendo know; `undefined` - the source failed. */
export interface HealthSources {
  database: boolean;
  /** Null without Redis. */
  redis: boolean | null | undefined;
  lastBookingAt: Date | null | undefined;
  email: EmailHealthSnapshot | undefined;
  codes: PhoneCodeSnapshot | undefined;
  salonSms: SalonSmsSnapshot | undefined;
  aiEnabled: boolean;
  aiSpending: AiDaySpending[] | undefined;
  assistant: AssistantHealthSnapshot | undefined;
}
