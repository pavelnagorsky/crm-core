import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import {
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
import { PlatformAdminGuard } from '../../auth/guards/platform-admin.guard.js';
import { PlatformSmsRequestDto } from '../dto/platform-sms-request.dto.js';
import { PlatformSmsResponseDto } from '../dto/platform-sms-response.dto.js';
import { PlatformSmsService } from '../services/platform-sms.service.js';

@ApiTags('Platform SMS')
@Controller('admin/platform/sms')
@UseGuards(PlatformAdminGuard)
@Auth()
@ApiForbiddenResponse({ description: 'Only platform administrators' })
export class PlatformSmsController {
  constructor(private readonly sms: PlatformSmsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'SMS of every business and phone codes of Klendo, newest first',
    description:
      'Without the text and the name of the client. The phone is partly hidden.',
  })
  @ApiOkResponse({ type: ApiResponse(PlatformSmsResponseDto) })
  async search(
    @Query() dto: PlatformSmsRequestDto,
  ): Promise<BaseResponseDto<PlatformSmsResponseDto>> {
    const page = await this.sms.search(
      dto,
      dto.page,
      dto.pageSize,
      dto.outcome,
    );
    return BaseResponseDto.success(PlatformSmsResponseDto.fromPage(page, dto));
  }
}
