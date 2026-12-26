const THREE_DIGIT_COUNTRY = /^(?:3[578]|42|9[679])\d/;

/** «+375 29 ···-45-67»: enough for its owner, nothing for a stranger at the screen. */
export function phoneTail(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 9) return `···${digits.slice(-2)}`;
  const country = countryOf(digits);
  const area = digits.slice(country.length, -7);
  return [`+${country}`, area, shortTail(digits)].filter(Boolean).join(' ');
}

/** «···-45-67». */
export function shortTail(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return `···-${digits.slice(-4, -2)}-${digits.slice(-2)}`;
}

function countryOf(digits: string): string {
  if (digits.startsWith('7')) return '7';
  return digits.slice(0, THREE_DIGIT_COUNTRY.test(digits) ? 3 : 2);
}

/** «+375 29 123-45-67». */
export function phoneText(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 9) return phone;
  const country = countryOf(digits);
  const number = `${digits.slice(-7, -4)}-${digits.slice(-4, -2)}-${digits.slice(-2)}`;
  return [`+${country}`, digits.slice(country.length, -7), number]
    .filter(Boolean)
    .join(' ');
}
