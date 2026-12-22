import { Module } from '@nestjs/common';
import { AppCacheModule } from '../../shared/cache/app-cache.module.js';
import { BrandModule } from '../brand/brand.module.js';
import { LocationModule } from '../location/location.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { UserModule } from '../user/user.module.js';
import { AdminAiConnectionsController } from './controllers/admin-ai-connections.controller.js';
import { BrandAiConnectionsController } from './controllers/brand-ai-connections.controller.js';
import { OAuthConsentController } from './controllers/oauth-consent.controller.js';
import { OAuthEndpointsController } from './controllers/oauth-endpoints.controller.js';
import { OAuthMetadataController } from './controllers/oauth-metadata.controller.js';
import { OAuthRegisterController } from './controllers/oauth-register.controller.js';
import { AiConnectionCleanupService } from './services/ai-connection-cleanup.service.js';
import { AiConnectionMailService } from './services/ai-connection-mail.service.js';
import { AiConnectionService } from './services/ai-connection.service.js';
import { AiConsentAccessService } from './services/ai-consent-access.service.js';
import { CimdFetcher } from './services/cimd-fetcher.service.js';
import { McpAccessTokens } from './services/mcp-access-tokens.service.js';
import { McpUrls } from './services/mcp-urls.service.js';
import { OAuthAuthorizeService } from './services/oauth-authorize.service.js';
import { OAuthClientService } from './services/oauth-client.service.js';
import { OAuthCodeExchangeService } from './services/oauth-code-exchange.service.js';
import { OAuthConnectionsFacade } from './services/oauth-connections.facade.js';
import { OAuthConsentService } from './services/oauth-consent.service.js';
import { OAuthRefreshRotationService } from './services/oauth-refresh-rotation.service.js';
import { OAuthTokenService } from './services/oauth-token.service.js';

/**
 * Klendo as the OAuth 2.1 authorization server of AI agents: metadata, program registration (CIMD, DCR), authorize,
 * the consent API of the cabinet, tokens, connections and their cleanup. Access, auth and JWT come from the global
 * `AuthModule`. Only `mcp` imports it, for the facade.
 */
@Module({
  imports: [
    AppCacheModule,
    BrandModule,
    LocationModule,
    NotificationsModule,
    UserModule,
  ],
  controllers: [
    OAuthMetadataController,
    OAuthEndpointsController,
    OAuthRegisterController,
    OAuthConsentController,
    BrandAiConnectionsController,
    AdminAiConnectionsController,
  ],
  providers: [
    McpUrls,
    CimdFetcher,
    OAuthClientService,
    OAuthAuthorizeService,
    OAuthConsentService,
    McpAccessTokens,
    OAuthCodeExchangeService,
    OAuthRefreshRotationService,
    OAuthTokenService,
    AiConsentAccessService,
    AiConnectionService,
    AiConnectionCleanupService,
    AiConnectionMailService,
    OAuthConnectionsFacade,
  ],
  exports: [OAuthConnectionsFacade],
})
export class OAuthServerModule {}
