import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { PlannedLine } from '../interfaces/planned-line.interface.js';

/**
 * Lines of a visit (docs/booking-party-api.md): every person gets the same services, a line
 * per person and service. Services that follow each other are a stage each; `together` (a
 * parallel bundle) puts them all in stage 0. In every stage the contact's lines go first.
 */
export function buildLines(
  serviceCount: number,
  together: boolean,
  partySize: number,
): PlannedLine[] {
  const lines: PlannedLine[] = [];
  const stages = together ? 1 : serviceCount;
  for (let stage = 0; stage < stages; stage += 1) {
    const services = together
      ? Array.from({ length: serviceCount }, (_, index) => index)
      : [stage];
    for (let person = 0; person < partySize; person += 1)
      for (const service of services)
        lines.push({ service, stage, clientShare: person === 0 });
  }
  return lines;
}

/**
 * Whose each line is when the cabinet sends lines: the first line of a service in a stage is
 * the contact's, the next ones of the same service in that stage are guests.
 */
export function clientShares(
  lines: readonly { serviceId: string; stage: number }[],
): boolean[] {
  const seen = new Set<string>();
  return lines.map((line) => {
    const key = `${line.stage}:${line.serviceId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** People in a visit: the most lines of one service in one stage. */
export function partySizeOf(
  lines: readonly { serviceId: string; stage: number }[],
): number {
  const counts = new Map<string, number>();
  for (const line of lines) {
    const key = `${line.stage}:${line.serviceId}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return Math.max(1, ...counts.values());
}

/** Too many lines for the channel: 400 BOOKING_TOO_MANY_LINES. */
export function assertLineCount(count: number, max: number): void {
  if (count > max)
    throw new AppException(
      ErrorCode.BOOKING_TOO_MANY_LINES,
      HttpStatus.BAD_REQUEST,
    );
}

/**
 * Every service with several people in one stage allows that many (Service.maxPartySize);
 * online also at most `publicMax`. Else 400 BOOKING_PARTY_NOT_ALLOWED.
 */
export function assertPartyAllowed(
  lines: readonly { serviceId: string; stage: number }[],
  maxPartySize: ReadonlyMap<string, number | null>,
  publicMax: number | null,
): void {
  const counts = new Map<string, number>();
  for (const line of lines) {
    const key = `${line.stage}:${line.serviceId}`;
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    const allowed = Math.min(
      maxPartySize.get(line.serviceId) ?? 1,
      publicMax ?? Infinity,
    );
    if (count > Math.max(1, allowed))
      throw new AppException(
        ErrorCode.BOOKING_PARTY_NOT_ALLOWED,
        HttpStatus.BAD_REQUEST,
      );
  }
}

/**
 * People of a bundle visit: a bundle for N people takes exactly N (or nothing, then N); a
 * regular bundle takes one person. Else 400 BOOKING_PARTY_NOT_ALLOWED.
 */
export function bundlePartySize(
  people: number | null,
  partySize: number | undefined,
): number {
  const size = partySize ?? people ?? 1;
  if (size !== (people ?? 1))
    throw new AppException(
      ErrorCode.BOOKING_PARTY_NOT_ALLOWED,
      HttpStatus.BAD_REQUEST,
    );
  return size;
}
