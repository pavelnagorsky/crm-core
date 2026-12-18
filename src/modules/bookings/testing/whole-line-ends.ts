import { LinePlacement } from '../../calendar/interfaces/line-placement.interface.js';

/** Line ends with the whole buffer, as CalendarFacade.lineEnds gives them away from a shift end. */
export async function wholeLineEnds(
  _locationId: string,
  lines: readonly LinePlacement[],
): Promise<Date[]> {
  return lines.map(
    (line) =>
      new Date(
        line.startAt.getTime() +
          (line.serviceMinutes + line.bufferMinutes) * 60_000,
      ),
  );
}
