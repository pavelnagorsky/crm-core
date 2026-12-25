import { createHash, timingSafeEqual } from 'node:crypto';

const digest = (value: string) => createHash('sha256').update(value).digest();

/** Compares in constant time: digests have one length, so neither the content nor the length of the secret leaks. */
export function sameSecret(given: unknown, expected: string): boolean {
  return (
    typeof given === 'string' &&
    timingSafeEqual(digest(given), digest(expected))
  );
}
