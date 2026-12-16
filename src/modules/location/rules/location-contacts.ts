export function trimContact(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() || null : value;
}
