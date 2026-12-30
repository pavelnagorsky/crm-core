import { NotificationsModule } from '../notifications/notifications.module.js';
import { HttpModule } from '@nestjs/axios';
import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AccessModule } from '../access/access.module.js';
import { UserController } from '../user/controllers/user.controller.js';
import { UserModule } from '../user/user.module.js';
import { AccountController } from './controllers/account.controller.js';
import { AuthController } from './controllers/auth.controller.js';
import { PermissionGuard } from './guards/permission.guard.js';
import { SessionGuard } from './guards/session.guard.js';
import { UserFromTokenPipe } from './pipes/user-from-token.pipe.js';
import { AccountAdminService } from './services/account-admin.service.js';
import { AccountCodesService } from './services/account-codes.service.js';
import { AccountCredentialsService } from './services/account-credentials.service.js';
import { AccountSessionsService } from './services/account-sessions.service.js';
import { AuthCleanupService } from './services/auth-cleanup.service.js';
import { AuthService } from './services/auth.service.js';
import { PasswordResetService } from './services/password-reset.service.js';
import { UserSignInsService } from './services/user-sign-ins.service.js';
import { GoogleOAuthStrategy } from './strategies/google.strategy.js';
import { JwtAccessStrategy } from './strategies/jwt-access.strategy.js';
import { JwtEmailStrategy } from './strategies/jwt-email.strategy.js';
import { JwtRefreshStrategy } from './strategies/jwt-refresh.strategy.js';
import { VkOAuthStrategy } from './strategies/vk.strategy.js';
import { YandexOAuthStrategy } from './strategies/yandex.strategy.js';

@Global()
@Module({
  imports: [
    AccessModule,
    UserModule,
    PassportModule.register({}),
    JwtModule.register({ global: true }),
    HttpModule,
    NotificationsModule,
  ],
  controllers: [AuthController, AccountController, UserController],
  providers: [
    AccountCodesService,
    AccountCredentialsService,
    AccountSessionsService,
    PasswordResetService,
    PermissionGuard,
    AuthService,
    AuthCleanupService,
    UserSignInsService,
    AccountAdminService,
    JwtAccessStrategy,
    JwtRefreshStrategy,
    JwtEmailStrategy,
    GoogleOAuthStrategy,
    VkOAuthStrategy,
    YandexOAuthStrategy,
    UserFromTokenPipe,
    SessionGuard,
  ],
  exports: [
    // SessionGuard is instantiated in the module of each guarded controller and needs AccessService there.
    AccessModule,
    PermissionGuard,
    PassportModule,
    AuthService,
    AccountAdminService,
    UserSignInsService,
    UserFromTokenPipe,
    SessionGuard,
  ],
})
export class AuthModule {}
