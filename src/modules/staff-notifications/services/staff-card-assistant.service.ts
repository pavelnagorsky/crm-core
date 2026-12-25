import { Injectable } from '@nestjs/common';
import { AiFeature } from '@prisma/client';
import { Claim } from '../../access/enums/claim.enum.js';
import { Permission } from '../../access/interfaces/permission.interface.js';
import { hasRequiredPermissions } from '../../access/utils/has-required-permissions.js';
import { Read, Write } from '../../access/utils/permission.js';
import { AiAllowanceService } from '../../ai-allowance/services/ai-allowance.service.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';

interface Place {
  brandId: string;
  locationId: string;
}

/** Whose cards have the buttons of the AI: it works in the business, has requests left, and the
 * person has the right. */
@Injectable()
export class StaffCardAssistant {
  constructor(private readonly allowance: AiAllowanceService) {}

  /** «Кого позвать?» */
  invites(
    principal: TokenPayloadDto,
    place: Place,
    now: Date,
  ): Promise<boolean> {
    return this.may(principal, Read(Claim.CLIENT), place, now);
  }

  /** «Ответить с ИИ» */
  answersReviews(
    principal: TokenPayloadDto,
    place: Place,
    now: Date,
  ): Promise<boolean> {
    return this.may(principal, Write(Claim.REVIEW), place, now);
  }

  private async may(
    principal: TokenPayloadDto,
    permission: Permission,
    place: Place,
    now: Date,
  ): Promise<boolean> {
    if (!hasRequiredPermissions(principal, [permission], place)) return false;
    const { on, allowance } = await this.allowance.view(
      principal,
      { brandId: place.brandId, feature: AiFeature.TEAM_ASSISTANT },
      now,
    );
    return on && (!allowance || allowance.used < allowance.limit);
  }
}
