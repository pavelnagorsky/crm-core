import { Module } from '@nestjs/common';
import { AiConnectionUsageService } from './services/ai-connection-usage.service.js';

/** Apart from `OAuthServerModule`, which carries the authorization server. */
@Module({
  providers: [AiConnectionUsageService],
  exports: [AiConnectionUsageService],
})
export class OAuthDirectoryModule {}
