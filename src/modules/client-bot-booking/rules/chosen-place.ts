import { BotPlace } from '../interfaces/bot-place.interface.js';

/** The one the person has chosen, or the only one. Null: they have to choose. */
export function chosenPlace(
  places: readonly BotPlace[],
  id: string | null,
): BotPlace | null {
  return (
    places.find((place) => place.id === id) ??
    (places.length === 1 ? places[0] : null)
  );
}
