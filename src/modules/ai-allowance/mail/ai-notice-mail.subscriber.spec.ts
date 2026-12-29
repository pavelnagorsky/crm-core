import { AiFeature, AiNoticeKind } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { AiStoppedVariant } from '../../notifications/enums/ai-stopped-variant.enum.js';
import { AiCeilingStep } from '../enums/ai-ceiling-step.enum.js';
import { AiNoticeMailSubscriber } from './ai-notice-mail.subscriber.js';

function setup({
  claimed = true,
  feature = AiFeature.TEAM_ASSISTANT as AiFeature,
} = {}) {
  const notifications = { enqueue: vi.fn() };
  const subscriber = new AiNoticeMailSubscriber(
    testDb({ $transaction: (run: Function) => run({}) }),
    { claim: async () => claimed } as never,
    notifications as never,
    {
      owners: async () => [{ email: 'o@e.co', firstName: 'Анна' }],
      admins: () => [{ email: 'a@k.by', firstName: null }],
    } as never,
    {
      billing: (id: string) => `https://k/${id}`,
      clientBot: (id: string) => `https://k/${id}/client-bot`,
      adminSettings: () => 'https://k/settings',
    } as never,
    { findName: async () => 'Локон' } as never,
  );
  const sent = () =>
    notifications.enqueue.mock.calls.map(([mail]) => mail.toEmail());
  return {
    notice: async (kind: AiNoticeKind, renewsOn: string | null = null) => {
      await subscriber.onNoticeDue({
        id: 'e',
        brandId: 'b',
        data: { feature, kind, requests: { used: 1, limit: 1, renewsOn } },
      } as never);
      return sent();
    },
    paused: async () => {
      await subscriber.onPaused({
        id: 'e',
        brandId: null,
        data: {
          feature,
          step: AiCeilingStep.PAUSED,
          day: '2026-12-25',
          limit: 10,
        },
      } as never);
      return sent();
    },
  };
}

it.each([
  [null, AiStoppedVariant.TRIAL],
  ['2027-01-01', AiStoppedVariant.REQUESTS],
])('the requests ran out, renewed on %s', async (renewsOn, variant) => {
  await expect(
    setup().notice(AiNoticeKind.REQUESTS_OVER, renewsOn),
  ).resolves.toEqual([
    {
      to: 'o@e.co',
      data: {
        recipientFirstName: 'Анна',
        brandId: 'b',
        brandName: 'Локон',
        variant,
        actionLink: 'https://k/b',
      },
    },
  ]);
});

it.each([
  [null, AiStoppedVariant.CLIENT_TRIAL],
  ['2027-01-14', AiStoppedVariant.CLIENT_PACK],
])('the dialogues of clients ran out, until %s', async (renewsOn, variant) => {
  const { notice } = setup({ feature: AiFeature.CLIENT_BOOKING });
  await expect(
    notice(AiNoticeKind.REQUESTS_OVER, renewsOn),
  ).resolves.toMatchObject([
    { data: { variant, actionLink: 'https://k/b/client-bot' } },
  ]);
});

it('no email while some are left', async () => {
  await expect(setup().notice(AiNoticeKind.REQUESTS_LOW)).resolves.toEqual([]);
});

it('a paused feature: an email to Klendo', async () => {
  await expect(setup().paused()).resolves.toEqual([
    {
      to: 'a@k.by',
      data: {
        feature: AiFeature.TEAM_ASSISTANT,
        variant: AiCeilingStep.PAUSED,
        limit: 10,
        actionLink: 'https://k/settings',
      },
    },
  ]);
});

it('an event delivered again sends nothing', async () => {
  const again = setup({ claimed: false });
  await expect(again.notice(AiNoticeKind.REQUESTS_OVER)).resolves.toEqual([]);
  await expect(again.paused()).resolves.toEqual([]);
});
