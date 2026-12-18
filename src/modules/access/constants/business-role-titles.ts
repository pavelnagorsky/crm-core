import { BusinessRole } from '@prisma/client';

/** Roles as the team screens name them. */
export const BUSINESS_ROLE_TITLES: Record<BusinessRole, string> = {
  [BusinessRole.OWNER]: 'Владелец',
  [BusinessRole.MANAGER]: 'Администратор',
  [BusinessRole.STAFF]: 'Сотрудник',
};
