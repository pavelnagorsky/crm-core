import { AiAllowanceService } from '../../ai-allowance/services/ai-allowance.service.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { PermissionAccess } from '../../access/enums/permission-access.enum.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { StaffCardAssistant } from './staff-card-assistant.service.js';

const NOW = new Date('2026-12-04T10:00:00Z');
const place = { brandId: 'brand', locationId: 'loc' };
/** Clients belong to the business, reviews to the location. */
const person = (claim: Claim, access: PermissionAccess, scope = 'L:loc') =>
  ({
    sub: 'u',
    brandMemberships: [],
    locationMemberships: [{ locationId: 'loc', brandId: 'brand' }],
    permissions: { [scope]: { [claim]: access } },
  }) as unknown as TokenPayloadDto;

function setup(on: boolean, used?: number) {
  const allowance = used === undefined ? null : { used, limit: 100 };
  const view = vi.fn().mockResolvedValue({ on, allowance });
  return {
    view,
    assistant: new StaffCardAssistant({
      view,
    } as unknown as AiAllowanceService),
  };
}

describe('StaffCardAssistant', () => {
  const reader = person(Claim.CLIENT, PermissionAccess.READ, 'G:brand');
  const manager = person(Claim.REVIEW, PermissionAccess.READ_WRITE);

  it('invites: reads clients and the AI is on', async () => {
    const { assistant } = setup(true);
    expect(await assistant.invites(reader, place, NOW)).toBe(true);
    expect(await assistant.answersReviews(manager, place, NOW)).toBe(true);
  });

  it('nothing while the AI is off or its requests are used up', async () => {
    const invites = (...state: Parameters<typeof setup>) =>
      setup(...state).assistant.invites(reader, place, NOW);
    expect(await invites(false)).toBe(false);
    expect(await invites(true, 100)).toBe(false);
    expect(await invites(true, 99)).toBe(true);
  });

  it('does not ask about the AI without the right', async () => {
    const { assistant, view } = setup(true);
    expect(await assistant.invites(manager, place, NOW)).toBe(false);
    const readsReviews = person(Claim.REVIEW, PermissionAccess.READ);
    expect(await assistant.answersReviews(readsReviews, place, NOW)).toBe(
      false,
    );
    expect(view).not.toHaveBeenCalled();
  });
});
