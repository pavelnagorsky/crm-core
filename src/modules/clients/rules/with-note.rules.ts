import { CLIENT_NOTES_LENGTH } from '../constants/client-notes.constants.js';

/** The note with one more line; null: longer than a note may be. The same line said again adds nothing. */
export function withNote(notes: string | null, line: string): string | null {
  if (notes?.split('\n').at(-1)?.trim() === line.trim()) return notes;
  const all = [notes?.trim(), line.trim()].filter(Boolean).join('\n');
  return all.length <= CLIENT_NOTES_LENGTH ? all : null;
}
