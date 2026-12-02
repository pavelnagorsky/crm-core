const KEY_BYTES = 32;
const HEX_KEY = /^[0-9a-fA-F]{64}$/;
const BASE64_KEY = /^[A-Za-z0-9+/]{43}=?$/;

/**
 * `SMS_CREDENTIALS_KEY`, the AES-256-GCM key of the secrets of SMS connections: 32 bytes as 64 hex characters
 * or base64. Missing or malformed, the SMS connection module fails startup instead of storing secrets unencrypted.
 */
export function smsCredentialsKey(value: string | undefined): Buffer {
  const key = value?.trim() ?? '';
  if (!key)
    throw new Error(
      'SMS_CREDENTIALS_KEY is required: 32 random bytes as hex or base64 (openssl rand -base64 32)',
    );
  const bytes = HEX_KEY.test(key)
    ? Buffer.from(key, 'hex')
    : BASE64_KEY.test(key)
      ? Buffer.from(key, 'base64')
      : null;
  if (bytes?.length !== KEY_BYTES)
    throw new Error(
      'SMS_CREDENTIALS_KEY must be 32 bytes as 64 hex characters or base64',
    );
  return bytes;
}
