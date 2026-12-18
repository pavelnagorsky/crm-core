const MINUTE_MS = 60_000;

/**
 * The interval a line takes (docs/resources-rental-tech.md, 5.1): the service, then the buffer cut by the end of the
 * shift. Only the service has to fit in the shift; a game 22:00-24:00 with a 10 minute cleanup ends at 24:00.
 * `shiftEndMs` null - no shift bound (a custom time line), the buffer stays whole.
 */
export function lineInterval(
  startMs: number,
  serviceMinutes: number,
  bufferMinutes: number,
  shiftEndMs: number | null,
): { startMs: number; serviceEndMs: number; endMs: number } {
  const serviceEndMs = startMs + serviceMinutes * MINUTE_MS;
  const bufferMs = bufferMinutes * MINUTE_MS;
  const room =
    shiftEndMs === null ? bufferMs : Math.max(0, shiftEndMs - serviceEndMs);
  return {
    startMs,
    serviceEndMs,
    endMs: serviceEndMs + Math.min(bufferMs, room),
  };
}
