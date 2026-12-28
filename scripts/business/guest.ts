import { Api } from './api.js';
import { rowsOf } from './setup.js';

export interface Account {
  email: string;
  password: string;
}

/** What a manager may do by default and a guest with a shared password may not. */
const FORBIDDEN = ['access.staff', 'ai.connection'];

/**
 * Lets the guest account into the salon as its manager: everything is seen, bookings and sales work, the salon itself, its
 * team and the plan stay out of reach. Repeated after every `reset`: a new salon knows nobody.
 */
export async function letGuestIn(owner: Api, origin: string, guest: Account, brandId: string): Promise<string> {
  const refusal = await signInRefusal(origin, guest);
  if (refusal?.includes('INVALID')) {
    const response = await post(origin, '/auth/register', { ...guest, firstName: 'Гость' });
    if (!response.ok) throw new Error(`Гость не создан: ${response.status} ${await response.text()}`);
    return `Создан вход ${guest.email}. Подтвердите почту по ссылке из письма и повторите guest`;
  }
  if (refusal) return `Гость ${guest.email} не входит: ${refusal}. Если почта не подтверждена, откройте ссылку из письма и повторите guest`;

  const access = `/brands/${brandId}/access`;
  const { version, entries } = await owner.get(`${access}/policies`);
  const changes = FORBIDDEN.filter((claim) =>
    entries.some((one: any) => one.role === 'MANAGER' && one.claim === claim && one.access === 'write' && one.allowed),
  ).map((claim) => ({ role: 'MANAGER', claim, access: 'write', effect: 'DENY' }));
  if (changes.length) await owner.patch(`${access}/policies`, { expectedVersion: version, changes });

  const visitor = new Api(origin, guest.email, guest.password);
  if (!rowsOf(await visitor.get('/brands')).some((one: any) => one.id === brandId)) {
    const { token } = await owner.post(`${access}/invitations`, { grants: [{ scope: 'BRAND', role: 'MANAGER' }] });
    await visitor.post('/access/invitations/accept', { token });
  }
  return `Гость ${guest.email} может войти`;
}

const post = (origin: string, path: string, body: unknown) =>
  fetch(origin + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

async function signInRefusal(origin: string, guest: Account): Promise<string | null> {
  const response = await post(origin, '/auth/login', guest);
  return response.ok ? null : `${response.status} ${(await response.json()).responseCode}`;
}
