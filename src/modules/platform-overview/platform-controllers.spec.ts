import { Type } from '@nestjs/common';
import { GUARDS_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { PlatformAdminGuard } from '../auth/guards/platform-admin.guard.js';
import { SessionGuard } from '../auth/guards/session.guard.js';
import { PlatformBusinessesController } from '../platform-businesses/controllers/platform-businesses.controller.js';
import { PlatformHealthController } from '../platform-health/controllers/platform-health.controller.js';
import { PlatformNotesController } from '../platform-notes/controllers/platform-notes.controller.js';
import { PlatformRequestsController } from '../platform-requests/controllers/platform-requests.controller.js';
import { PlatformUsersController } from '../platform-users/controllers/platform-users.controller.js';
import { PlatformOverviewController } from './controllers/platform-overview.controller.js';

const CONTROLLERS: Type[] = [
  PlatformBusinessesController,
  PlatformHealthController,
  PlatformNotesController,
  PlatformOverviewController,
  PlatformRequestsController,
  PlatformUsersController,
];

describe('controllers of the platform admin panel', () => {
  it.each(CONTROLLERS.map((type) => [type.name, type] as const))(
    '%s is open to the platform admin only',
    (_name, type) => {
      expect(Reflect.getMetadata(PATH_METADATA, type)).toMatch(
        /^admin\/platform/,
      );
      expect(Reflect.getMetadata(GUARDS_METADATA, type)).toEqual([
        JwtAuthGuard,
        SessionGuard,
        PlatformAdminGuard,
      ]);
    },
  );
});
