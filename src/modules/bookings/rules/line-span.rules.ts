const MINUTE_MS = 60_000;

/**
 * The span the price engine reads for an hourly line (docs/resources-rental-tech.md, 5.2): the start and
 * the end of the service, without the buffer. Sent with every line that has a time; the engine reads it
 * only for RANGE services.
 */
export function lineSpan(line: { startAt: Date; serviceDuration: number }): {
  startMs: number;
  endMs: number;
} {
  const startMs = line.startAt.getTime();
  return { startMs, endMs: startMs + line.serviceDuration * MINUTE_MS };
}
