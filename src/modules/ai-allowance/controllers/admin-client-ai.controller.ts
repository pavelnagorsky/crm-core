import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { PlatformAdminGuard } from '../../auth/guards/platform-admin.guard.js';
import { GiveAiDaysDto } from '../../billing/dto/give-ai-days.dto.js';
import { GiveAiDialogsDto } from '../../billing/dto/give-ai-dialogs.dto.js';
import { RecordAiPaymentDto } from '../../billing/dto/record-ai-payment.dto.js';
import { UpdateAiOwnTermsDto } from '../../billing/dto/update-ai-own-terms.dto.js';
import { AdminClientAiDto } from '../dto/admin-client-ai.dto.js';
import { AdminClientAi } from '../interfaces/admin-client-ai.interface.js';
import { AdminClientAiService } from '../services/admin-client-ai.service.js';

@ApiTags('Billing administration')
@Controller('admin/subscriptions/:brandId/ai')
@UseGuards(PlatformAdminGuard)
@Auth()
@ApiForbiddenResponse({
  description: 'Only platform administrators can manage billing',
})
@ApiNotFoundResponse({ description: 'Subscription not found' })
export class AdminClientAiController {
  constructor(private readonly ai: AdminClientAiService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Get the AI for clients of a brand',
    description: 'Term, trial, months with what is used, cost and payments.',
  })
  @ApiOkResponse({ type: ApiResponse(AdminClientAiDto) })
  async find(
    @Param('brandId', ParseUUIDPipe) brandId: string,
  ): Promise<BaseResponseDto<AdminClientAiDto>> {
    return this.answer(this.ai.find(brandId));
  }

  @Post('payments')
  @ApiOperation({
    summary: 'Record a payment for the AI for clients',
    description:
      'Received outside the request flow; applied at once. The plan and its term stay.',
  })
  @ApiOkResponse({ type: ApiResponse(AdminClientAiDto) })
  @ApiBadRequestResponse({ description: 'SUBSCRIPTION_PAYMENT_DATE_INVALID' })
  @ApiConflictResponse({
    description:
      'AI_UPGRADE_OUTDATED: no paid month has fewer dialogues than the pack; SUBSCRIPTION_PAYMENT_PENDING with the open request in the payload: confirm it or repeat with replacePending',
  })
  async recordPayment(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: RecordAiPaymentDto,
    @TokenPayload() payload: TokenPayloadDto,
  ): Promise<BaseResponseDto<AdminClientAiDto>> {
    return this.answer(this.ai.recordPayment(brandId, dto, payload.sub));
  }

  @Post('days')
  @ApiOperation({
    summary: 'Give days of the AI for clients',
    description:
      'The trial or the last month gets longer; when all is over, new days start today.',
  })
  @ApiOkResponse({ type: ApiResponse(AdminClientAiDto) })
  async giveDays(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: GiveAiDaysDto,
    @TokenPayload() payload: TokenPayloadDto,
  ): Promise<BaseResponseDto<AdminClientAiDto>> {
    return this.answer(this.ai.giveDays(brandId, dto, payload.sub));
  }

  @Post('return-dialogs')
  @ApiOperation({
    summary: 'Give dialogues back',
    description: 'To this month only, or to the trial that goes on.',
  })
  @ApiOkResponse({ type: ApiResponse(AdminClientAiDto) })
  @ApiConflictResponse({
    description: 'AI_NO_PERIOD: no trial and no paid month, give days first',
  })
  async giveDialogs(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: GiveAiDialogsDto,
    @TokenPayload() payload: TokenPayloadDto,
  ): Promise<BaseResponseDto<AdminClientAiDto>> {
    return this.answer(this.ai.giveDialogs(brandId, dto, payload.sub));
  }

  @Put()
  @ApiOperation({
    summary: 'Set the own pack of a brand and switch its AI',
    description: 'The pack is for the next payment. Paid months stay.',
  })
  @ApiOkResponse({ type: ApiResponse(AdminClientAiDto) })
  async setOwnTerms(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: UpdateAiOwnTermsDto,
    @TokenPayload() payload: TokenPayloadDto,
  ): Promise<BaseResponseDto<AdminClientAiDto>> {
    return this.answer(this.ai.setOwnTerms(brandId, dto, payload.sub));
  }

  private async answer(
    ai: Promise<AdminClientAi>,
  ): Promise<BaseResponseDto<AdminClientAiDto>> {
    return BaseResponseDto.success(AdminClientAiDto.of(await ai));
  }
}
