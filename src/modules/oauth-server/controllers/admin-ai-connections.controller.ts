import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
import { PlatformAdminGuard } from '../../auth/guards/platform-admin.guard.js';
import { AdminAiConnectionsResponseDto } from '../dto/admin-ai-connections-response.dto.js';
import { AiConnectionItemDto } from '../dto/ai-connection-item.dto.js';
import { AiConnectionSearchRequestDto } from '../dto/ai-connection-search-request.dto.js';
import { AiConnectionService } from '../services/ai-connection.service.js';

/** Admin page «ИИ-агенты»: connections of platform admins to the whole platform. */
@ApiTags('AI agents administration')
@Controller('admin/ai-connections')
@UseGuards(PlatformAdminGuard)
@Auth()
export class AdminAiConnectionsController {
  constructor(private readonly connections: AiConnectionService) {}

  @Get()
  @ApiOperation({ summary: 'Working PLATFORM connections of platform admins' })
  @ApiOkResponse({ type: ApiResponse(AdminAiConnectionsResponseDto) })
  async list(
    @Query() dto: AiConnectionSearchRequestDto,
  ): Promise<BaseResponseDto<AdminAiConnectionsResponseDto>> {
    const { items, totalItems } = await this.connections.listPlatform(dto);
    return BaseResponseDto.success(
      new AdminAiConnectionsResponseDto(
        items.map(AiConnectionItemDto.from),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Revoke any AI agent connection' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'No such working connection' })
  async revoke(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.connections.revokeAny(id);
  }
}
