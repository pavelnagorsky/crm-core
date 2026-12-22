import { Injectable, Logger } from '@nestjs/common';
import { OAuthClient, OAuthClientKind } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import regularExpressions from '../../../shared/regular-expressions.js';
import { OAuthClientInfo } from '../interfaces/oauth-client.interface.js';
import { CimdFetcher } from './cimd-fetcher.service.js';

/** Programs asking for access: CIMD (an https `client_id`, not stored) or DCR (`OAuthClient` rows). */
@Injectable()
export class OAuthClientService {
  private readonly logger = new Logger(OAuthClientService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly cimd: CimdFetcher,
  ) {}

  /** The program by its `client_id`, or null when it is unknown or its metadata is not acceptable. */
  async resolve(clientId: unknown): Promise<OAuthClientInfo | null> {
    if (typeof clientId !== 'string' || !clientId) return null;
    if (clientId.startsWith('https://')) {
      try {
        const document = await this.cimd.fetch(clientId);
        return {
          id: clientId,
          name: document.clientName,
          kind: OAuthClientKind.CIMD,
          redirectUris: document.redirectUris,
        };
      } catch (error) {
        this.logger.warn(
          `client metadata refused: clientId=${clientId} reason=${(error as Error).message}`,
        );
        return null;
      }
    }
    if (!regularExpressions.uuid.test(clientId)) return null;
    const client = await this.db.oAuthClient.findUnique({
      where: { id: clientId },
    });
    return client
      ? {
          id: client.id,
          name: client.name,
          kind: OAuthClientKind.DCR,
          redirectUris: client.redirectUris,
        }
      : null;
  }

  register(name: string, redirectUris: string[]): Promise<OAuthClient> {
    return this.db.oAuthClient.create({ data: { name, redirectUris } });
  }
}
