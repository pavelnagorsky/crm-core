import { createHash } from 'node:crypto';

/** Of everything a bot gets, the version of a booking included: a new version always edits the message. */
export function screenHash(screen: object): string {
  return createHash('sha256').update(JSON.stringify(screen)).digest('hex');
}
