import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { StageLayout } from '../interfaces/stage-layout.interface.js';
import { StageInterval } from '../interfaces/stage-interval.interface.js';
import { StageLine } from '../interfaces/stage-line.interface.js';

/**
 * Stages of a visit (docs/booking-stages-api.md): lines of one stage start together, stage
 * `s + 1` starts when the longest line of stage `s` ends. Only the set of lines of a stage
 * matters, not their order.
 */
export function stageLayout(lines: readonly StageLine[]): StageLayout {
  const lengths: number[] = [];
  for (const line of lines)
    lengths[line.stage] = Math.max(lengths[line.stage] ?? 0, lineLength(line));
  const offsets: number[] = [];
  let envelope = 0;
  for (let stage = 0; stage < lengths.length; stage += 1) {
    offsets.push(envelope);
    envelope += lengths[stage] ?? 0;
  }
  const serviceEnvelope = lines.reduce(
    (end, line) => Math.max(end, offsets[line.stage] + line.serviceMinutes),
    0,
  );
  return { offsets, envelope, serviceEnvelope };
}

/** Minutes a line takes before the next stage: the service and the whole buffer. */
export function lineLength(line: StageLine): number {
  return line.serviceMinutes + line.bufferMinutes;
}

/** Stage numbers made dense (0..k without gaps), keeping their order. */
export function normalizeStages(stages: readonly number[]): number[] {
  const rank = new Map(
    [...new Set(stages)]
      .sort((a, b) => a - b)
      .map((stage, index) => [stage, index]),
  );
  return stages.map((stage) => rank.get(stage)!);
}

/** Stages a request names must be dense: 0..k, every one with a line. */
export function assertDenseStages(stages: readonly number[]): void {
  const used = new Set(stages);
  for (let stage = 0; stage < used.size; stage += 1) {
    if (!used.has(stage))
      throw new AppException(
        ErrorCode.BOOKING_STAGES_INVALID,
        HttpStatus.BAD_REQUEST,
      );
  }
}

/** A stage with two lines or more: its lines need distinct staff. */
export function hasSharedStage(stages: readonly number[]): boolean {
  return new Set(stages).size < stages.length;
}

const FIVE_MINUTES_MS = 5 * 60_000;

/**
 * Line intervals of a visit by stages; stage numbers may have gaps, they are made dense first.
 * Without `endAt` a stage starts when the longest line of the one before ends and every line
 * keeps its length, the whole buffer included: the caller cuts it by the shift of the line's staff member. With `endAt` (a custom end) every stage gets a share of the visit by its
 * length and its lines take the whole stage interval; inner stage bounds fall on the 5-minute grid,
 * the last stage ends at `endAt`.
 */
export function stageIntervals(
  lines: readonly StageLine[],
  startAt: Date,
  endAt: Date | null,
): StageInterval[] {
  const stages = normalizeStages(lines.map((line) => line.stage));
  const dense = lines.map((line, index) => ({ ...line, stage: stages[index] }));
  const { offsets, envelope } = stageLayout(dense);
  const at = (minutes: number) =>
    new Date(startAt.getTime() + minutes * 60_000);
  if (!endAt)
    return dense.map((line) => ({
      stage: line.stage,
      startAt: at(offsets[line.stage]),
      endAt: at(offsets[line.stage] + lineLength(line)),
    }));

  const totalMs = endAt.getTime() - startAt.getTime();
  if (totalMs <= 0 || envelope <= 0)
    throw new AppException(
      ErrorCode.BOOKING_INVALID_INTERVAL,
      HttpStatus.BAD_REQUEST,
    );
  const bounds: { startAt: Date; endAt: Date }[] = [];
  let cursor = startAt.getTime();
  offsets.forEach((offset, stage) => {
    const stageEnd =
      stage === offsets.length - 1
        ? endAt.getTime()
        : // Inner bounds on the 5-minute grid: an hourly line takes only multiples of 5.
          startAt.getTime() +
          Math.round(
            (totalMs * ((offsets[stage + 1] ?? envelope) - offsets[0])) /
              envelope /
              FIVE_MINUTES_MS,
          ) *
            FIVE_MINUTES_MS;
    if (stageEnd <= cursor)
      throw new AppException(
        ErrorCode.BOOKING_INVALID_INTERVAL,
        HttpStatus.BAD_REQUEST,
      );
    bounds.push({ startAt: new Date(cursor), endAt: new Date(stageEnd) });
    cursor = stageEnd;
  });
  return dense.map((line) => ({ stage: line.stage, ...bounds[line.stage] }));
}
