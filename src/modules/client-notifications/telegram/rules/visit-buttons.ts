import { Booking } from '@prisma/client';
import { ClientChangeWay } from '../../../bookings/enums/client-change-way.enum.js';
import { ClientChangePolicy } from '../../../bookings/interfaces/client-change-policy.interface.js';
import {
  canClientBeLate,
  clientChangeWay,
} from '../../../bookings/rules/booking-client.rules.js';
import type { ClientButton } from '../../../client-bot/interfaces/client-button.type.js';
import { pressButton } from '../../../client-bot/rules/client-screen.js';
import { VisitActions } from '../interfaces/visit-actions.interface.js';

export function visitActions(
  booking: Pick<Booking, 'status' | 'startAt'>,
  policy: ClientChangePolicy,
  now: Date,
): VisitActions {
  return {
    changeWay: clientChangeWay(booking, policy, now),
    canBeLate: canClientBeLate(booking, now),
  };
}

/** The same under every message about a visit. */
export function visitButtons(
  id: string,
  { changeWay, canBeLate }: VisitActions,
): ClientButton[][] {
  return [
    ...(canBeLate ? [[pressButton('Опаздываю', { do: 'late', id })]] : []),
    ...(changeWay === ClientChangeWay.SELF
      ? [
          [
            pressButton('Перенести', { do: 'move', id }),
            pressButton('Отменить', { do: 'cancel', id }, 'danger'),
          ],
        ]
      : []),
    ...(changeWay === ClientChangeWay.ASK
      ? [[askButton('move', id)], [askButton('cancel', id)]]
      : []),
  ];
}

/** The client cannot do it alone: the wish goes to the people of the salon. */
export function askButton(action: 'move' | 'cancel', id: string): ClientButton {
  return action === 'move'
    ? pressButton('Попросить перенести', { do: 'askMove', id })
    : pressButton('Попросить отменить', { do: 'askCancel', id });
}
