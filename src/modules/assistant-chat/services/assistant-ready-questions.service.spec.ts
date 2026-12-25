import { Claim } from '../../access/enums/claim.enum.js';
import { PermissionAccess } from '../../access/enums/permission-access.enum.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { AssistantReadyQuestionsService } from './assistant-ready-questions.service.js';

const NOW = new Date('2026-12-04T10:00:00Z');
const user = (access: PermissionAccess) =>
  ({
    sub: 'u',
    brandMemberships: [],
    locationMemberships: [{ locationId: 'loc', brandId: 'brand' }],
    permissions: { 'L:loc': { [Claim.REVIEW]: access } },
  }) as unknown as TokenPayloadDto;
const owner = user(PermissionAccess.READ_WRITE);
const card = { brandId: 'brand', locationId: 'loc', reviewId: 'rev' };

function setup(found: object | null = card) {
  const findUnanswered = vi.fn().mockResolvedValue({
    rating: 4,
    text: ' Хорошо, звоните 8 029 123 45 67 ',
    authorFirstName: 'Анна',
  });
  const reviewOf = vi.fn().mockResolvedValue(found);
  const service = new AssistantReadyQuestionsService(
    {
      findById: async () => ({
        id: 'loc',
        brandId: 'brand',
        name: 'Центр',
        timezone: 'Europe/Minsk',
      }),
    } as never,
    { reviewOf } as never,
    { findUnanswered } as never,
  );
  return { service, findUnanswered, reviewOf };
}

describe('AssistantReadyQuestionsService', () => {
  it('invite: names the day and the branch', async () => {
    const { service } = setup();
    const place = { locationId: 'loc', day: '2026-12-05' };
    expect(await service.invite(place, NOW)).toEqual({
      brandId: 'brand',
      words: expect.stringMatching(/суббота, 5 декабря, Центр/) as string,
    });
  });

  it('review: gives the model what the card shows', async () => {
    const { service, reviewOf, findUnanswered } = setup();
    const { brandId, words: text } = (await service.reviewReply(
      owner,
      'card',
    ))!;
    expect(brandId).toBe('brand');
    expect(reviewOf).toHaveBeenCalledWith('card', 'u');
    expect(findUnanswered).toHaveBeenCalledWith('loc', 'rev');
    expect(text).toContain('review_id=rev, location_id=loc');
    expect(text).toMatch(/Оценка 4 из 5, автор: .*Анна/);
    expect(text).toContain('Хорошо');
    expect(text).toContain('(текст клиента)');
    expect(text).not.toContain('123 45 67');
  });

  it('review: knows no card of someone else', async () => {
    const { service, findUnanswered } = setup(null);
    expect(await service.reviewReply(owner, 'card')).toBeNull();
    expect(findUnanswered).not.toHaveBeenCalled();
  });

  it('review: asks for the right to answer', async () => {
    const { service, findUnanswered } = setup();
    await expect(
      service.reviewReply(user(PermissionAccess.READ), 'card'),
    ).rejects.toMatchObject({ status: 403 });
    expect(findUnanswered).not.toHaveBeenCalled();
  });
});
