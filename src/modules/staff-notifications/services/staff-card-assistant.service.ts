import { Injectable } from '@nestjs/common';
import { AiFeature } from '@prisma/client';
import { Claim } from '../../access/enums/claim.enum.js';
import { hasRequiredPermissions } from '../../access/utils/has-required-permissions.js';
import { Write } from '../../access/utils/permission.js';
import { AiAllowanceService } from '../../ai-allowance/services/ai-allowance.service.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';

/** Whose cards have the buttons of the AI. */
@Injectable()
export class StaffCardAssistant {
  constructor(private readonly allowance: AiAllowanceService) {}

  /** «Ответить с ИИ»: the AI works in the business, has requests left, and the person may answer. */
  async answersReviews(
    principal: TokenPayloadDto,
    place: { brandId: string; locationId: string },
    now: Date,
  ): Promise<boolean> {
    if (!hasRequiredPermissions(principal, [Write(Claim.REVIEW)], place))
      return false;
    const { on, allowance } = await this.allowance.view(
      principal,
      { brandId: place.brandId, feature: AiFeature.TEAM_ASSISTANT },
      now,
    );
    return on && (!allowance || allowance.used < allowance.limit);
  }
}
