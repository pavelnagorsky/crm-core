import { GUARDS_METADATA } from '@nestjs/common/constants.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { OptionalJwtAuthGuard } from '../../auth/guards/optional-jwt-auth.guard.js';
import { PlatformAdminGuard } from '../../auth/guards/platform-admin.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import { AdminSupportController } from './admin-support.controller.js';
import { PublicSupportController } from './public-support.controller.js';

describe('Support controllers access', () => {
  it('authenticates and validates the session before checking the platform role', () => {
    expect(
      Reflect.getMetadata(GUARDS_METADATA, AdminSupportController),
    ).toEqual([JwtAuthGuard, SessionGuard, PlatformAdminGuard]);
  });

  it('accepts guests and signed-in users on the public endpoint', () => {
    expect(
      Reflect.getMetadata(
        GUARDS_METADATA,
        PublicSupportController.prototype.create,
      ),
    ).toEqual([OptionalJwtAuthGuard]);
  });
});
