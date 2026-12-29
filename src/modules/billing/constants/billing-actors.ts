import { BillingActorRole } from '@prisma/client';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { BillingActor } from '../interfaces/billing-actor.interface.js';

const AUDIT_ACTORS: Record<BillingActorRole, Omit<AuditActor, 'id'>> = {
  [BillingActorRole.OWNER]: { name: 'Владелец', role: AuditActorRole.OWNER },
  [BillingActorRole.ADMIN]: { name: 'Klendo', role: AuditActorRole.SUPPORT },
  [BillingActorRole.SYSTEM]: { name: 'Система', role: AuditActorRole.SYSTEM },
  [BillingActorRole.PROVIDER]: {
    name: 'Платёжный сервис',
    role: AuditActorRole.INTEGRATION,
  },
  [BillingActorRole.PAYER]: {
    name: 'Плательщик по ссылке',
    role: AuditActorRole.SYSTEM,
  },
};

export const BillingActors = {
  owner: (userId: string): BillingActor => ({
    id: userId,
    role: BillingActorRole.OWNER,
  }),
  admin: (userId: string | null): BillingActor => ({
    id: userId,
    role: BillingActorRole.ADMIN,
  }),
  system: (): BillingActor => ({ id: null, role: BillingActorRole.SYSTEM }),
  provider: (): BillingActor => ({ id: null, role: BillingActorRole.PROVIDER }),
  payer: (): BillingActor => ({ id: null, role: BillingActorRole.PAYER }),
  /** The actor of a billing domain event. */
  audit: (actor: BillingActor): AuditActor => ({
    ...AUDIT_ACTORS[actor.role],
    ...(actor.id ? { id: actor.id } : {}),
  }),
};
