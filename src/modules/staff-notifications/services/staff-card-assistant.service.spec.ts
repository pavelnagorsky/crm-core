import { AiAllowanceService } from '../../ai-allowance/services/ai-allowance.service.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { PermissionAccess } from '../../access/enums/permission-access.enum.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { StaffCardAssistant } from './staff-card-assistant.service.js';

const NOW = new Date('2026-12-04T10:00:00Z');
const place = { brandId: 'brand', locationId: 'loc' };
const person = (access: PermissionAccess) =>
  ({
    sub: 'u',
    brandMemberships: [],
    locationMemberships: [{ locationId: 'loc', brandId: 'brand' }],
    permissions: { 'L:loc': { [Claim.REVIEW]: access } },
  }) as unknown as TokenPayloadDto;
const manager = person(PermissionAccess.READ_WRITE);

function setup(on: boolean, used?: number) {
  const allowance = used === undefined ? null : { used, limit: 100 };
  const view = vi.fn().mockResolvedValue({ on, allowance });
  const service = new StaffCardAssistant({
    view,
  } as unknown as AiAllowanceService);
  return {
    view,
    answers: (who: TokenPayloadDto) => service.answersReviews(who, place, NOW),
  };
}

describe('StaffCardAssistant', () => {
  it('offers an answer while the AI is on and has requests left', async () => {
    expect(await setup(true).answers(manager)).toBe(true);
    expect(await setup(true, 99).answers(manager)).toBe(true);
    expect(await setup(true, 100).answers(manager)).toBe(false);
    expect(await setup(false).answers(manager)).toBe(false);
  });

  it('does not ask about the AI without the right', async () => {
    const { answers, view } = setup(true);
    expect(await answers(person(PermissionAccess.READ))).toBe(false);
    expect(view).not.toHaveBeenCalled();
  });
});
