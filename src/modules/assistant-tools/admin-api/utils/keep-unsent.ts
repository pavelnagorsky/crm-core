import { SchemaObject } from '@nestjs/swagger';
import { bodyMistakes } from './body-mistakes.js';

export interface KeptBody {
  body: Record<string, unknown>;
  /** Filled now, not sent and not fit to be sent back as they are read: the save may clear them. */
  atRisk: string[];
  /** Neither sent nor told by the record: nobody knows whether the save clears something. */
  unseen: string[];
}

/**
 * PUT saves a record as a whole, and the model names only what it changes: some fields it does not even see (phones and
 * e-mails are hidden from it). The rest is taken from the record as it is now, except the fields the route itself
 * keeps when they are left out (`keeps`).
 */
export function keepUnsent(
  schema: SchemaObject,
  sent: Record<string, unknown>,
  current: Record<string, unknown>,
  keeps: 'all' | readonly string[] = [],
): KeptBody {
  const body = { ...sent };
  const atRisk: string[] = [];
  const unseen: string[] = [];
  const fields = (schema.properties ?? {}) as Record<string, SchemaObject>;
  for (const [name, field] of Object.entries(fields)) {
    const isRequired = !!schema.required?.includes(name);
    if (name in sent) continue;
    if (!isRequired && (keeps === 'all' || keeps.includes(name))) continue;
    const value = current[name];
    const fits =
      value !== undefined && !bodyMistakes(field, value, name).length;
    if (fits && (value !== null || isRequired)) body[name] = value;
    // A required field that is not filled is a mistake of the request, and the API is not called.
    else if (value === null || isRequired) continue;
    else (value === undefined ? unseen : atRisk).push(name);
  }
  return { body, atRisk, unseen };
}
