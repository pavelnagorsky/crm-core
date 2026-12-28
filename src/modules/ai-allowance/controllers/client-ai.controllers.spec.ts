import { GUARDS_METADATA } from '@nestjs/common/constants.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read, Write } from '../../access/utils/permission.js';
import { PERMISSIONS_KEY } from '../../auth/guards/permission.guard.js';
import { PlatformAdminGuard } from '../../auth/guards/platform-admin.guard.js';
import { AdminClientAiController } from './admin-client-ai.controller.js';
import { ClientAiController } from './client-ai.controller.js';

it('the team of the booking pages reads, only the owner tries and buys', () => {
  const { prototype } = ClientAiController;
  const permissions = (name: keyof ClientAiController) =>
    Reflect.getMetadata(PERMISSIONS_KEY, prototype[name]);
  expect(permissions('state')).toEqual([Read(Claim.BOOKING_CHANNEL)]);
  for (const name of [
    'startTrial',
    'quote',
    'requestPayment',
    'cancelPending',
  ] as const)
    expect(permissions(name)).toEqual([Write(Claim.BILLING)]);
});

it('the admin panel is for the administrators of Klendo', () => {
  expect(
    Reflect.getMetadata(GUARDS_METADATA, AdminClientAiController),
  ).toContain(PlatformAdminGuard);
});
