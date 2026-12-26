import { ClientBotChoice } from '../../client-bot/interfaces/client-bot-choice.interface.js';
import { MoveChoice } from '../interfaces/move-choice.type.js';
import { PlaceChoice } from '../interfaces/place-choice.interface.js';
import { VisitChoice } from '../interfaces/visit-choice.type.js';

type Choice = VisitChoice | MoveChoice | PlaceChoice;

/** A numbered button; its handler reads the value back by `do`. */
export function choice(
  label: string,
  value: Choice,
  style: ClientBotChoice['style'] = null,
): ClientBotChoice {
  return { label, value: value as unknown as ClientBotChoice['value'], style };
}

export function readChoice<T extends Choice['do']>(
  value: unknown,
): Extract<Choice, { do: T }> {
  return value as Extract<Choice, { do: T }>;
}
