import { Body, Controller, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Write } from '../../access/utils/permission.js';
import { auditActorFromToken } from '../../audit/utils/audit-actor-from-token.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { BonusAdjustmentResultDto } from '../dto/bonus-adjustment-result.dto.js';
import { BonusAdjustmentDto } from '../dto/bonus-adjustment.dto.js';
import { BonusAdjustmentService } from '../services/bonus-adjustment.service.js';

/** Manual grant and deduction of bonuses (docs/loyalty-stage2-api.md, section 8). */
@ApiTags('Loyalty')
@Controller('brands/:brandId/loyalty/bonus-adjustments')
export class BonusAdjustmentsController {
  constructor(private readonly adjustments: BonusAdjustmentService) {}

  @ApiOperation({
    summary: 'Grant or deduct bonuses',
    description:
      'For clients of the brand. A deduction takes at most the balance: items[].amount is what was taken. A repeat with the same idempotencyKey writes nothing and returns the first result. notify (GRANT only) sends the BONUS_EARNED SMS whatever its switch, no email.',
  })
  @ApiOkResponse({ type: ApiResponse(BonusAdjustmentResultDto) })
  @ApiBadRequestResponse({ description: 'VALIDATION_ERROR; the location is not an active location of the brand' })
  @ApiNotFoundResponse({ description: 'A client is not in the brand' })
  @ApiConflictResponse({ description: 'BONUS_PROGRAM_DISABLED' })
  @Permissions(Write(Claim.LOYALTY_MANAGE))
  @HttpCode(HttpStatus.OK)
  @Post()
  async adjust(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() body: BonusAdjustmentDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BonusAdjustmentResultDto>> {
    const result = await this.adjustments.adjust(
      brandId,
      body.toInput(),
      auditActorFromToken(token, brandId),
    );
    return BaseResponseDto.success(BonusAdjustmentResultDto.from(result));
  }
}
