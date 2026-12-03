import { GUARDS_METADATA } from '@nestjs/common/constants.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { PlatformAdminGuard } from '../../auth/guards/platform-admin.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import { AdminFeedbackController } from './admin-feedback.controller.js';

describe('AdminFeedbackController', () => {
  it('authenticates and validates the session before checking the platform role', () => {
    expect(
      Reflect.getMetadata(GUARDS_METADATA, AdminFeedbackController),
    ).toEqual([JwtAuthGuard, SessionGuard, PlatformAdminGuard]);
  });
});
