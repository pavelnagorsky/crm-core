import { ClientQuestionCard } from './client-question-card.interface.js';
import { TelegramActionView } from './telegram-action-view.interface.js';
import { TelegramBookingScreen } from './telegram-booking-screen.interface.js';
import { TelegramCardText } from './telegram-card-text.interface.js';
import { TelegramClientScreen } from './telegram-client-screen.interface.js';
import { TelegramDayBooking } from './telegram-day-booking.interface.js';

import { TelegramAnswerExtras } from './telegram-answer-extras.interface.js';

/** What the bot draws, docs/telegram-bot-api.md «Outbox». */
export type TelegramScreen =
  | {
      kind: 'card';
      data: {
        id: string;
        /** Version of the booking: a press answers the version the person saw. */
        version: string | null;
        text: TelegramCardText;
        actions: (
          'wait' | 'confirm' | 'move' | 'cancel' | 'reviewReply' | 'invite'
        )[];
        phoneUnverified: boolean;
        url: string | null;
        /** «Написать нам»: only the card that asks for it. */
        supportUrl: string | null;
        freed: { location: string; day: string } | null;
        /** Buttons in one row instead of «Открыть в Klendo». */
        links: { label: string; url: string }[];
        /** The booking behind «Открыть запись». */
        opens: string | null;
      };
    }
  | {
      kind: 'tomorrow';
      data: {
        day: string;
        brand: string | null;
        shifts: {
          location: { id: string; name: string };
          hours: { from: string; to: string };
          bookings: TelegramDayBooking[];
        }[];
        canInvite: boolean;
        calendarUrl: string;
      };
    }
  | {
      kind: 'daySummary';
      data: {
        day: string;
        brand: string | null;
        location: { id: string; name: string };
        revenue: string;
        visits: number;
        newClients: number;
        cancelled: number;
        tomorrow: {
          bookings: number;
          loadPercent: number;
          requests: number;
        } | null;
        canInvite: boolean;
      };
    }
  | {
      kind: 'answer';
      data: { request: string; choices: string[] } & TelegramAnswerExtras;
    }
  | { kind: 'action'; data: TelegramActionView }
  | { kind: 'answerStopped'; data: Record<string, never> }
  | { kind: 'answerFailed'; data: { request: string } }
  | { kind: 'booking'; data: TelegramBookingScreen }
  | { kind: 'client'; data: TelegramClientScreen }
  | { kind: 'clientQuestion'; data: ClientQuestionCard }
  | { kind: 'replaced'; data: { account: string; url: string } };
