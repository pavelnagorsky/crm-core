/** With a plus in any shape; without one a solid number or a local one in groups: «8 (029) 123-45-67». */
const PHONES = [
  /\+\d[\d\s().-]{7,}\d/g,
  /(?<![\w-])\d{9,15}(?![\w-])/g,
  /(?<![\w.-])(?:\d{1,3}[\s.()-]*)?\(?\d{2,3}\)?[\s.()-]*\d{3}[\s.-]*\d{2}[\s.-]*\d{2}(?![\w-])/g,
];
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;

const HIDDEN_PHONE = '[телефон скрыт]';
const HIDDEN_EMAIL = '[почта скрыта]';

/** Phones and e-mails of clients never leave for the model: a person looks at them in the cabinet. */
export function hideContacts(text: string): string {
  return PHONES.reduce(
    (hidden, phone) => hidden.replace(phone, HIDDEN_PHONE),
    text.replace(EMAIL, HIDDEN_EMAIL),
  );
}

/** The model sends back what it was shown: saved as it is, it would wipe the real contact. */
export const hasHiddenContacts = (text: string) =>
  text.includes(HIDDEN_PHONE) || text.includes(HIDDEN_EMAIL);
