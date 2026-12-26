import { Body, Controller, Get, Header, Put, UseGuards } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponseArray } from '../../../../shared/dto/api-response-array.dto.js';
import { BaseResponseDto } from '../../../../shared/dto/base-response.dto.js';
import { Auth } from '../../../auth/decorators/auth.decorator.js';
import { PlatformAdminGuard } from '../../../auth/guards/platform-admin.guard.js';
import { AiPackService } from '../../addons/services/ai-pack.service.js';
import { AiPackDto } from '../../dto/ai-pack.dto.js';
import { UpdateAiPacksDto } from '../../dto/update-ai-packs.dto.js';
import { AiPackWithPrices } from '../../interfaces/ai-pack-with-prices.interface.js';

@ApiTags('Billing administration')
@Controller('admin/ai-packs')
@UseGuards(PlatformAdminGuard)
@Auth()
@ApiForbiddenResponse({
  description: 'Only platform administrators can manage billing',
})
export class AdminAiPacksController {
  constructor(private readonly packs: AiPackService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Get the packs of the AI for clients',
    description: 'Sizes and prices by country, month and year.',
  })
  @ApiOkResponse({ type: ApiResponseArray(AiPackDto) })
  async findAll(): Promise<BaseResponseDto<AiPackDto[]>> {
    return this.answer(this.packs.findAll());
  }

  @Put()
  @ApiOperation({
    summary: 'Replace the packs of the AI for clients',
    description: 'Paid months keep their size, open requests their amount.',
  })
  @ApiOkResponse({ type: ApiResponseArray(AiPackDto) })
  @ApiConflictResponse({ description: 'BILLING_PRICE_CURRENCY_MISMATCH' })
  async replace(
    @Body() dto: UpdateAiPacksDto,
  ): Promise<BaseResponseDto<AiPackDto[]>> {
    return this.answer(this.packs.replace(dto));
  }

  private async answer(
    packs: Promise<AiPackWithPrices[]>,
  ): Promise<BaseResponseDto<AiPackDto[]>> {
    return BaseResponseDto.success((await packs).map(AiPackDto.fromEntity));
  }
}
