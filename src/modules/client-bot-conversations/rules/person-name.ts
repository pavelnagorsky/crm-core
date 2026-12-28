/** Telegram lets a person have no visible name. */
export function personName(name: string): string {
  return name.trim() || 'Клиент';
}
