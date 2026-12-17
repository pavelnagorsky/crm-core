import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { StageLayout } from '../interfaces/stage-layout.interface.js';
import { StageLine } from '../interfaces/stage-line.interface.js';

/**
 * Stages of a visit (docs/booking-stages-api.md): lines of one stage start together, stage
 * `s + 1` starts when the longest line of stage `s` ends. Only the set of lines of a stage
 * matters, not their order.
 */
export function stageLayout(lines: readonly StageLine[]): StageLayout {
  const lengths: number[] = [];
  for (const line of lines)
    lengths[line.stage] = Math.max(lengths[line.stage] ?? 0, line.durationMinutes);
  const offsets: number[] = [];
  let envelope = 0;
  for (let stage = 0; stage < lengths.length; stage += 1) {
    offsets.push(envelope);
    envelope += lengths[stage] ?? 0;
  }
  return { offsets, envelope };
}

/** Stages of lines that follow each other (a stage per line) or start together (all in 0). */
export function modeStages(count: number, together: boolean): number[] {
  return Array.from({ length: count }, (_, index) => (together ? 0 : index));
}

/** Stage numbers made dense (0..k without gaps), keeping their order. */
export function normalizeStages(stages: readonly number[]): number[] {
  const rank = new Map(
    [...new Set(stages)].sort((a, b) => a - b).map((stage, index) => [stage, index]),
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
