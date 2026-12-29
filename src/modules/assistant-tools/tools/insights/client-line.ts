import { idTail } from '../../format/id-tail.js';
import { ToolRecord } from '../../interfaces/tool-record.interface.js';

/** «Анна Ковалёва»: the name as the cabinet shows it; a client without one is «Без имени». */
export function clientName(client: {
  firstName: string | null;
  lastName: string | null;
}): string {
  const name = [client.firstName, client.lastName]
    .filter((part) => part && part.trim())
    .join(' ')
    .trim();
  return name || 'Без имени';
}

/** «Анна Ковалёва, +375291234567 [client_id=...]»: a client line the next call can use. */
export function clientLine(
  client: {
    id: string;
    firstName: string | null;
    lastName: string | null;
    phone: string | null;
  },
  extra: string[] = [],
): string {
  const facts = [clientName(client), client.phone, ...extra].filter(Boolean);
  return `${facts.join(', ')} ${idTail({ client_id: client.id })}`;
}

/** The clients of the lines, for the buttons under an answer. */
export const clientRecords = (
  clients: readonly (Parameters<typeof clientName>[0] & {
    id: string;
    lastVisit?: string;
  })[],
): ToolRecord[] =>
  clients.map((client) => ({
    kind: 'client',
    id: client.id,
    name: [client.firstName, client.lastName].filter(Boolean).join(' '),
    ...(client.lastVisit && { lastVisit: client.lastVisit }),
  }));
