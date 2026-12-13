import { randomInt } from 'crypto';
import { smsTextVariables } from './sms-text.rules.js';

const CODE_ALPHABET =
  '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
export const SHORT_LINK_CODE_LENGTH = 7;
/** Same length as a real code: the worst case counts the exact length. */
const SAMPLE_CODE = 'Ab3dE7k';
const CODE_PATTERN = /^[0-9A-Za-z]{1,16}$/;

/** 7 random characters of [0-9A-Za-z]. */
export function shortLinkCode(): string {
  let code = '';
  for (let i = 0; i < SHORT_LINK_CODE_LENGTH; i++)
    code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
}

export function isShortLinkCode(value: string): boolean {
  return CODE_PATTERN.test(value);
}

/** Host of the frontend domain, without the scheme: `klendo.by`. */
export function shortLinkHost(domain: string): string {
  try {
    return new URL(domain).host;
  } catch {
    return domain.replace(/^[a-z]+:\/\//i, '').replace(/\/+$/, '');
  }
}

/** `klendo.by/v/Ab3dE7k`: no scheme, phones make it a link anyway. */
/** `https://klendo.by` of the frontend domain; https when the domain has no scheme. */
export function shortLinkOrigin(domain: string): string {
  try {
    return new URL(domain).origin;
  } catch {
    return `https://${shortLinkHost(domain)}`;
  }
}

export function shortLinkUrl(host: string, code: string): string {
  return `${host}/v/${code}`;
}

/** `klendo.by/r/Ab3dE7k`: the link of a mailing message to the booking page (docs/mailings-api.md, section 6). */
export function mailingLinkUrl(host: string, code: string): string {
  return `${host}/r/${code}`;
}

/** A mailing link of the real length, for the worst-case length of a mailing text. */
export function mailingLinkSample(host: string): string {
  return mailingLinkUrl(host, SAMPLE_CODE);
}

/** A link of the real length, for the worst-case length of a text. */
export function shortLinkSample(host: string): string {
  return shortLinkUrl(host, SAMPLE_CODE);
}

export function usesLink(template: string): boolean {
  return smsTextVariables(template).includes('link');
}
