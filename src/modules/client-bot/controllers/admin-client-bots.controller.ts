import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
import { PlatformAdminGuard } from '../../auth/guards/platform-admin.guard.js';
import { AdminClientBotSearchRequestDto } from '../dto/admin-client-bot-search-request.dto.js';
import { AdminClientBotSearchResponseDto } from '../dto/admin-client-bot-search-response.dto.js';
import { AdminClientBotDto } from '../dto/admin-client-bot.dto.js';
import { StopClientBotDto } from '../dto/stop-client-bot.dto.js';
import { AdminClientBots } from '../services/admin-client-bots.service.js';

@ApiTags('Client bots administration')
@Controller('admin/client-bots')
@UseGuards(PlatformAdminGuard)
@Auth()
@ApiForbiddenResponse({ description: 'Only platform administrators' })
export class AdminClientBotsController {
  constructor(private readonly bots: AdminClientBots) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Bots of salons',
    description: 'Without the replaced ones, the newest first.',
  })
  @ApiOkResponse({ type: ApiResponse(AdminClientBotSearchResponseDto) })
  async search(
    @Query() dto: AdminClientBotSearchRequestDto,
  ): Promise<BaseResponseDto<AdminClientBotSearchResponseDto>> {
    const { items, totalItems } = await this.bots.search(dto);
    return BaseResponseDto.success(
      new AdminClientBotSearchResponseDto(
        items.map(AdminClientBotDto.fromBrand),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @Post(':id/stop')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Stop a bot; its owner sees the reason' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'CLIENT_BOT_NOT_FOUND' })
  async stop(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { reason }: StopClientBotDto,
  ): Promise<void> {
    await this.bots.setStopped(id, reason);
  }

  @Post(':id/resume')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Let a stopped bot work again' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'CLIENT_BOT_NOT_FOUND' })
  async resume(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.bots.setStopped(id, null);
  }
}
