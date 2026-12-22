import { createHash, timingSafeEqual } from 'node:crypto';
import regularExpressions from '../../../shared/regular-expressions.js';

/** PKCE S256 (RFC 7636): base64url(sha256(verifier)) equals the challenge, compared in constant time. */
export function verifyPkceS256(verifier: unknown, challenge: string): boolean {
  if (
    typeof verifier !== 'string' ||
    !regularExpressions.pkceValue.test(verifier)
  )
    return false;
  const expected = Buffer.from(
    createHash('sha256').update(verifier).digest('base64url'),
  );
  const actual = Buffer.from(challenge);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
