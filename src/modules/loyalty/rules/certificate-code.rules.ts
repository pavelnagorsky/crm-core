import { randomInt } from 'crypto';
import {
  CERTIFICATE_CODE_ALPHABET,
  CERTIFICATE_CODE_GROUP,
  CERTIFICATE_CODE_LENGTH,
  CERTIFICATE_PUBLIC_PATH,
  CERTIFICATE_SERIAL_DIGITS,
  PUBLIC_TOKEN_ALPHABET,
  PUBLIC_TOKEN_LENGTH,
} from '../constants/loyalty.constants.js';

/** Random integer in [0, max): crypto by default, injectable for tests. */
export type RandomIndex = (max: number) => number;

function randomString(
  alphabet: string,
  length: number,
  random: RandomIndex,
): string {
  let value = '';
  for (let i = 0; i < length; i++) value += alphabet[random(alphabet.length)];
  return value;
}

/** 7 cryptographically random characters of the certificate alphabet, stored without a hyphen. */
export function generateCertificateCode(
  random: RandomIndex = randomInt,
): string {
  return randomString(
    CERTIFICATE_CODE_ALPHABET,
    CERTIFICATE_CODE_LENGTH,
    random,
  );
}

/** Random characters of the public alphabet for the public page link. */
export function generatePublicToken(random: RandomIndex = randomInt): string {
  return randomString(PUBLIC_TOKEN_ALPHABET, PUBLIC_TOKEN_LENGTH, random);
}

/**
 * The stored form of an entered code: upper case, spaces and hyphens removed. Null when the
 * result is not 7 characters of the alphabet: such a code is simply «not found».
 */
export function normalizeCertificateCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]+/g, '');
  if (code.length !== CERTIFICATE_CODE_LENGTH) return null;
  for (const char of code)
    if (!CERTIFICATE_CODE_ALPHABET.includes(char)) return null;
  return code;
}

/** The displayed code: K7M-4QX2. */
export function formatCertificateCode(code: string): string {
  return `${code.slice(0, CERTIFICATE_CODE_GROUP)}-${code.slice(CERTIFICATE_CODE_GROUP)}`;
}

/** The displayed serial number: № 000124. */
export function formatCertificateSerial(serialNumber: number): string {
  return `№ ${String(serialNumber).padStart(CERTIFICATE_SERIAL_DIGITS, '0')}`;
}

/** Origin of the frontend domain setting; https when the setting has no scheme. */
function frontendOrigin(domain: string): string {
  try {
    return new URL(domain).origin;
  } catch {
    return `https://${domain.replace(/^[a-z]+:\/\//i, '').replace(/\/+$/, '')}`;
  }
}

/** Full link of the public certificate page: https://klendo.by/c/<token>. */
export function certificatePublicUrl(domain: string, token: string): string {
  return `${frontendOrigin(domain)}${CERTIFICATE_PUBLIC_PATH}${token}`;
}
