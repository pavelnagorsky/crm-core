import { canonicalPhone } from '../../../shared/phone/canonical-phone.js';
import { isPhoneTail } from '../../../shared/phone/phone-search-patterns.js';
import regularExpressions from '../../../shared/regular-expressions.js';
import { TypedClient } from '../interfaces/typed-client.interface.js';
import { typedPersonName } from './typed-person-name.js';

/** A country code and an operator: shorter ones are not a mobile number. */
const PHONE_DIGITS = 10;

/** «Анна 29 123-45-67», «Анна», a number or its end; null: it is about something else. */
export function typedClient(text: string): TypedClient | null {
  const [typed] = regularExpressions.phoneInText.exec(text) ?? [];
  const phone = typed && wholePhone(typed);
  if (phone) {
    const rest = text
      .replace(typed, ' ')
      .replace(/[\s,;:]+/g, ' ')
      .trim();
    const name = rest ? typedPersonName(rest) : null;
    // «Анна 29 123-45-67 завтра в 15 на маникюр» is a request, not a client.
    return rest && !name ? null : { name, phone, tail: null };
  }
  const digits = text.replace(regularExpressions.nonDigit, '');
  if (regularExpressions.phoneLike.test(text.trim()) && isPhoneTail(digits))
    return { name: null, phone: null, tail: digits };
  const name = typedPersonName(text);
  return name ? { name, phone: null, tail: null } : null;
}

/** A number of any national form in the stored one; null: too short or too long. */
function wholePhone(typed: string): string | null {
  const digits = typed.replace(regularExpressions.nonDigit, '');
  const isLocal = !typed.startsWith('+');
  // «029 123-45-67» is a Belarusian number too.
  const local = digits.length === 10 ? digits.replace(/^0/, '') : digits;
  const phone =
    isLocal && local.length === 9
      ? `+375${local}`
      : isLocal && local.length === 10
        ? `+7${digits}`
        : canonicalPhone(typed);
  return phone.length > PHONE_DIGITS && regularExpressions.phone.test(phone)
    ? phone
    : null;
}
