import regularExpressions from '../regular-expressions.js';

const KEY_BYTES = 32;

/**
 * An AES-256-GCM key from the environment: 32 bytes as 64 hex characters or base64. Missing or malformed, it throws
 * with the name of the variable instead of storing secrets unencrypted.
 */
export function readSecretKey(name: string, value: string | undefined): Buffer {
  const key = value?.trim() ?? '';
  if (!key)
    throw new Error(
      `${name} is required: 32 random bytes as hex or base64 (openssl rand -base64 32)`,
    );
  const bytes = regularExpressions.secretKeyHex.test(key)
    ? Buffer.from(key, 'hex')
    : regularExpressions.secretKeyBase64.test(key)
      ? Buffer.from(key, 'base64')
      : null;
  if (bytes?.length !== KEY_BYTES)
    throw new Error(`${name} must be 32 bytes as 64 hex characters or base64`);
  return bytes;
}
