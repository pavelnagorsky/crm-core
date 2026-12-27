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
import { AdminAiPackDto } from '../../dto/admin-ai-pack.dto.js';
import { UpdateAiPacksDto } from '../../dto/update-ai-packs.dto.js';
import { AiPackInUse } from '../../interfaces/ai-pack-in-use.interface.js';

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
  @ApiOkResponse({ type: ApiResponseArray(AdminAiPackDto) })
  async findAll(): Promise<BaseResponseDto<AdminAiPackDto[]>> {
    return this.answer(this.packs.findAllInUse());
  }

  @Put()
  @ApiOperation({
    summary: 'Replace the packs of the AI for clients',
    description:
      'Paid months keep their size, open requests their amount. A pack left out is deleted only when no business uses or asks to pay for it; it can always go off sale with active: false.',
  })
  @ApiOkResponse({ type: ApiResponseArray(AdminAiPackDto) })
  @ApiConflictResponse({
    description:
      'BILLING_PRICE_CURRENCY_MISMATCH, AI_PACK_IN_USE with the sizes in payload.dialogs',
  })
  async replace(
    @Body() dto: UpdateAiPacksDto,
  ): Promise<BaseResponseDto<AdminAiPackDto[]>> {
    return this.answer(this.packs.replace(dto));
  }

  private async answer(
    packs: Promise<AiPackInUse[]>,
  ): Promise<BaseResponseDto<AdminAiPackDto[]>> {
    return BaseResponseDto.success((await packs).map(AdminAiPackDto.fromPack));
  }
}
