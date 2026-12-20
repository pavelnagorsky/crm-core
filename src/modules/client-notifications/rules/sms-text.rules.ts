import { TimeUtils } from '../../../shared/time/time.utils.js';
import {
  SMS_SERVICE_NAME_RESERVE,
  SmsTextVariable,
} from '../constants/sms-text.constants.js';
import { SmsTextValues } from '../interfaces/sms-text-values.interface.js';

const VARIABLE = /\{([^{}]*)\}/g;

/** Names of the `{...}` placeholders of a template, known or not. */
export function smsTextVariables(template: string): string[] {
  return [...template.matchAll(VARIABLE)].map((match) => match[1]);
}

/** Substitutes the known variables; anything else stays as written. */
export function renderSmsText(template: string, values: SmsTextValues): string {
  return template.replace(VARIABLE, (whole, name: string) =>
    Object.hasOwn(values, name)
      ? (values[name as SmsTextVariable] ?? whole)
      : whole,
  );
}

/** `ДД.ММ` and `ЧЧ:ММ` of an instant in the location zone. */
export function smsDateTime(
  at: Date,
  timezone: string,
): { date: string; time: string } {
  const p = TimeUtils.toZonedParts(at, timezone);
  const pad = (value: number) => String(value).padStart(2, '0');
  return {
    date: `${pad(p.day)}.${pad(p.month)}`,
    time: `${pad(p.hour)}:${pad(p.minute)}`,
  };
}

/** "Город, адрес" of a location, or empty. */
export function smsAddress(
  city: string | null,
  addressLine: string | null,
): string {
  return [city, addressLine].filter(Boolean).join(', ');
}

/** A service title longer than the reserve is cut to it, the last character being «…». */
export function smsServiceName(title: string): string {
  const trimmed = title.trim();
  return trimmed.length > SMS_SERVICE_NAME_RESERVE
    ? `${trimmed.slice(0, SMS_SERVICE_NAME_RESERVE - 1).trimEnd()}…`
    : trimmed;
}

/** The reason as a sentence of its own («Заболел тренер.»), so a text without one needs no comma. */
export function smsReason(reason: string | null): string {
  const text = reason?.trim() ?? '';
  return !text || /[.!?…]$/.test(text) ? text : `${text}.`;
}

/** What an empty variable left behind: double spaces, spaces at the ends. */
export function tidySmsText(text: string): string {
  return text.replace(/ {2,}/g, ' ').trim();
}

/** Staff names once each, in order. */
export function smsStaff(names: string[]): string {
  return [...new Set(names.map((name) => name.trim()).filter(Boolean))].join(
    ', ',
  );
}
