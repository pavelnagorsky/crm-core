import { Injectable } from '@nestjs/common';
import { AiConnectionKind } from '@prisma/client';
import { AccessService } from '../../access/services/access.service.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { BillingFacade } from '../../billing/billing.facade.js';
import { ToolAudience } from '../../assistant-tools/enums/tool-audience.enum.js';
import { ActiveConnection } from '../../oauth-server/interfaces/active-connection.interface.js';
import { OAuthConnectionsFacade } from '../../oauth-server/services/oauth-connections.facade.js';
import { McpCallContext } from '../interfaces/mcp-call-context.interface.js';

/**
 * Who acts in an MCP call: the person's live access (as `SessionGuard` reads it), narrowed to a BRAND connection's
 * locations and level. A PLATFORM connection carries the live role: without ADMIN no tool is visible.
 */
@Injectable()
export class McpContextService {
  constructor(
    private readonly access: AccessService,
    private readonly billing: BillingFacade,
    private readonly connections: OAuthConnectionsFacade,
  ) {}

  /** Null when the person no longer exists. */
  async build(
    connection: ActiveConnection,
    now = new Date(),
  ): Promise<McpCallContext | null> {
    const access = await this.access.userAccess(connection.userId);
    if (!access) return null;
    const live: TokenPayloadDto = {
      sub: connection.userId,
      role: access.role,
      firstName: connection.userFirstName ?? undefined,
      lastName: connection.userLastName ?? undefined,
      brandMemberships: access.brandMemberships,
      locationMemberships: access.locationMemberships,
      permissions: access.permissions,
    };
    const brandId = connection.brandId ?? undefined;
    const isBrand = connection.kind === AiConnectionKind.BRAND && !!brandId;
    return {
      tool: {
        user: this.connections.actingUser(connection, live),
        callerId: connection.id,
        connectionId: connection.id,
        audiences: [
          connection.kind === AiConnectionKind.PLATFORM
            ? ToolAudience.PLATFORM
            : ToolAudience.SALON,
        ],
        level: connection.level,
        clientName: connection.clientName,
        brandId,
        locationIds: isBrand ? connection.locationIds : [],
        now,
      },
      blocked: isBrand
        ? await this.billing.isBrandBlocked(brandId, now)
        : false,
    };
  }
}
