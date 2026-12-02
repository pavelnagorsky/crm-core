import { Transform } from 'class-transformer';

/** Account emails are stored trimmed and lowercased: mailbox providers ignore case. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function NormalizeEmail(): PropertyDecorator {
  return Transform(({ value }) =>
    typeof value === 'string' ? normalizeEmail(value) : value,
  );
}
