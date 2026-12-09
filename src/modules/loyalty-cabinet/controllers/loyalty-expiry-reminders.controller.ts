import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Write } from '../../access/utils/permission.js';
import { auditActorFromToken } from '../../audit/utils/audit-actor-from-token.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { RemindExpiryResponseDto } from '../dto/remind-expiry-response.dto.js';
import { RemindExpiryDto } from '../dto/remind-expiry.dto.js';
import { LoyaltyExpiryRemindersService } from '../services/loyalty-expiry-reminders.service.js';

const KEY_MAX_LENGTH = 120;

@ApiTags('Loyalty')
@Controller('brands/:brandId/loyalty')
export class LoyaltyExpiryRemindersController {
  constructor(private readonly reminders: LoyaltyExpiryRemindersService) {}

  @ApiOperation({
    summary: 'Remind clients that their certificates and abonements end soon',
    description:
      'One account or many (certificates and abonements together, 1 to 200). Each client gets the message of the automatic expiring notice by SMS. A manual reminder is always sent; the answer lists the accounts it reached (done) and the ones it skipped with a reason. A repeat with the same Idempotency-Key returns the first answer and sends nothing.',
  })
  @ApiHeader({ name: 'Idempotency-Key', required: true, description: 'Up to 120 characters.' })
  @ApiOkResponse({ type: ApiResponse(RemindExpiryResponseDto) })
  @ApiBadRequestResponse({ description: 'VALIDATION_ERROR: no Idempotency-Key, or not 1 to 200 account ids' })
  @ApiConflictResponse({ description: 'LOYALTY_REMINDER_IN_PROGRESS: the first request with this key is still running' })
  @Permissions(Write(Claim.LOYALTY))
  @Post('expiry-reminders')
  @HttpCode(HttpStatus.OK)
  async remind(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() dto: RemindExpiryDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<RemindExpiryResponseDto>> {
    const key = idempotencyKey?.trim();
    if (!key || key.length > KEY_MAX_LENGTH)
      throw new AppException(ErrorCode.VALIDATION_ERROR, HttpStatus.BAD_REQUEST, [
        { field: 'Idempotency-Key', error: 'Idempotency-Key must be 1 to 120 characters' },
      ]);
    return BaseResponseDto.success(
      await this.reminders.request(brandId, key, dto.accountIds, auditActorFromToken(token, brandId)),
    );
  }
}
