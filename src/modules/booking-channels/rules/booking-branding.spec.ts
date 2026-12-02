import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { lockedShowBranding } from './booking-branding.js';

const owner = { id: 'u1', name: 'Owner', role: AuditActorRole.OWNER };
const admin = { id: 'a1', name: 'Admin', role: AuditActorRole.SUPPORT };

describe('lockedShowBranding', () => {
  it('lets a platform admin turn it off and on', () => {
    expect(lockedShowBranding(admin, false, true)).toBe(false);
    expect(lockedShowBranding(admin, true, false)).toBe(true);
  });

  it('creates it shown for anyone else', () => {
    expect(lockedShowBranding(owner, false, null)).toBe(true);
  });

  it('keeps the stored value for anyone else', () => {
    expect(lockedShowBranding(owner, true, false)).toBe(false);
    expect(lockedShowBranding(owner, false, true)).toBe(true);
  });
});
