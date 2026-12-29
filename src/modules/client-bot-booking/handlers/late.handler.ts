import { Injectable } from '@nestjs/common';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { LateTold } from '../../booking-lateness/enums/late-told.enum.js';
import { BookingLatenessService } from '../../booking-lateness/services/booking-lateness.service.js';
import { OLD_BUTTON } from '../../client-bot/constants/client-bot.constants.js';
import { ClientBotEventType } from '../../client-bot/enums/client-bot-event-type.enum.js';
import { ClientBotAnswer } from '../../client-bot/interfaces/client-bot-answer.interface.js';
import { ClientBotHandler } from '../../client-bot/interfaces/client-bot-handler.interface.js';
import { ClientBotTurn } from '../../client-bot/interfaces/client-bot-turn.interface.js';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import { ClientBotRegistry } from '../../client-bot/services/client-bot-registry.service.js';
import { DraftStep } from '../interfaces/draft-step.interface.js';
import { LateChoice } from '../interfaces/late-choice.interface.js';
import {
  howLateAnswer,
  lateTestScreen,
  lateToldScreen,
  lateTooOftenScreen,
  notLateScreen,
} from '../rules/late-screens.js';
import { inPlace, newMessage } from '../rules/step-of.js';
import { OwnVisits } from '../services/own-visits.service.js';

/** «Опаздываю» and the minutes. */
@Injectable()
export class LateHandler implements ClientBotHandler {
  readonly keys = ['press:late', 'choice:lateBy'] as const;
  readonly worksWhenClosed = true;

  constructor(
    private readonly own: OwnVisits,
    private readonly lateness: BookingLatenessService,
    private readonly messages: ClientBotMessages,
    registry: ClientBotRegistry,
  ) {
    registry.addHandler(this);
  }

  async handle(turn: ClientBotTurn): Promise<string | null> {
    if (turn.event.type !== ClientBotEventType.PRESS) return null;
    const { press } = turn.event;
    if (press.do === 'late') return this.ask(newMessage(turn), press.id);
    const { bookingId, minutes } = turn.choice as unknown as LateChoice;
    return this.tell(inPlace(turn), bookingId, minutes);
  }

  private async ask(
    step: DraftStep,
    bookingId: string,
  ): Promise<string | null> {
    const visit = await this.own.find(step, bookingId);
    if (!visit) return OLD_BUTTON;
    await this.answer(
      step,
      bookingId,
      visit.canBeLate ? howLateAnswer(bookingId) : { screen: notLateScreen() },
    );
    return null;
  }

  private async tell(
    step: DraftStep,
    bookingId: string,
    minutes: number,
  ): Promise<string | null> {
    const { chat, isTest, now } = step;
    const visit = await this.own.find(step, bookingId);
    if (!visit) return OLD_BUTTON;
    if (!visit.canBeLate) {
      await this.answer(step, bookingId, { screen: notLateScreen() });
      return null;
    }
    const { booking, place } = visit;
    if (isTest) {
      await this.answer(step, bookingId, { screen: lateTestScreen() });
      return null;
    }
    const told = await this.lateness.tell(
      booking,
      { minutes, chatId: chat.id },
      {
        name: [booking.clientFirstName, booking.clientLastName]
          .filter(Boolean)
          .join(' '),
        role: AuditActorRole.CLIENT,
      },
      now,
    );
    const screens = {
      [LateTold.TOLD]: () => lateToldScreen(minutes, place.phone),
      [LateTold.TOO_OFTEN]: () => lateTooOftenScreen(place.phone),
      [LateTold.NOT_EXPECTED]: notLateScreen,
    };
    await this.answer(step, bookingId, { screen: screens[told]() });
    return null;
  }

  private async answer(
    { chat, instead }: DraftStep,
    bookingId: string,
    answer: Pick<ClientBotAnswer, 'screen' | 'choices'>,
  ): Promise<void> {
    await this.messages.answer(chat.id, { ...answer, bookingId, instead });
  }
}
