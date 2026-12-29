import { AiFeature } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { AssistantUsageService } from './assistant-usage.service.js';

const feature = AiFeature.TEAM_ASSISTANT;
const paid = {
  on: true,
  period: '2026-12',
  limit: 1_000,
  isOwnLimit: false,
  renewsOn: '2027-01-01',
};

function setup(access: object = paid) {
  const assistantRequest = { groupBy: vi.fn() };
  const service = new AssistantUsageService(
    testDb({ assistantRequest }),
    { aiAccess: async () => access } as never,
    { used: async () => 13 } as never,
    {
      findAccessParticipants: async () => [
        { id: 'olga', firstName: 'Ольга', lastName: null },
      ],
    } as never,
  );
  return { service, assistantRequest };
}

describe('AssistantUsageService', () => {
  it('the requests of the period and who used them', async () => {
    const { service, assistantRequest } = setup();
    assistantRequest.groupBy.mockResolvedValue([
      { userId: 'olga', _count: { _all: 9 } },
      { userId: 'nameless', _count: { _all: 4 } },
    ]);
    await expect(service.ofBrand('b')).resolves.toEqual({
      feature,
      requests: {
        used: 13,
        limit: 1_000,
        isOwnLimit: false,
        renewsOn: '2027-01-01',
      },
      people: [
        { userId: 'olga', name: 'Ольга', requests: 9 },
        { userId: 'nameless', name: 'Без имени', requests: 4 },
      ],
    });
    expect(assistantRequest.groupBy.mock.calls[0][0].where).toEqual({
      brandId: 'b',
      period: '2026-12',
    });
  });

  it('off: nothing to show', async () => {
    const { service, assistantRequest } = setup({ on: false });
    await expect(service.ofBrand('b')).resolves.toEqual({
      feature,
      requests: null,
      people: [],
    });
    expect(assistantRequest.groupBy).not.toHaveBeenCalled();
  });
});
