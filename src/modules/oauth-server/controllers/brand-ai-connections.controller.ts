import {
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import {
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { AiConnectionItemDto } from '../dto/ai-connection-item.dto.js';
import { AiConnectionSearchRequestDto } from '../dto/ai-connection-search-request.dto.js';
import { BrandAiConnectionsResponseDto } from '../dto/brand-ai-connections-response.dto.js';
import { AiConnectionListScope } from '../enums/ai-connection-list-scope.enum.js';
import { AiConsentAccessService } from '../services/ai-consent-access.service.js';
import { AiConnectionService } from '../services/ai-connection.service.js';

/** Tab «ИИ-агенты» of «Доступы»: own connections, or the whole brand with access.policy write. */
@ApiTags('AI agents')
@Controller('brands/:brandId/ai-connections')
@Auth()
export class BrandAiConnectionsController {
  constructor(
    private readonly connections: AiConnectionService,
    private readonly access: AiConsentAccessService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Working AI agent connections of the brand',
    description:
      'Own connections (scope=own); with access.policy write in the brand every connection (scope=all). ' +
      'Any member of the brand may read own ones.',
  })
  @ApiOkResponse({ type: ApiResponse(BrandAiConnectionsResponseDto) })
  @ApiForbiddenResponse({ description: 'Not a member of the brand' })
  async list(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Query() dto: AiConnectionSearchRequestDto,
    @TokenPayload() user: TokenPayloadDto,
  ): Promise<BaseResponseDto<BrandAiConnectionsResponseDto>> {
    if (!this.access.isMember(user, brandId)) throw new ForbiddenException();
    const all = this.access.canManageAll(user, brandId);
    const { items, totalItems } = await this.connections.listForBrand(
      brandId,
      all ? null : user.sub,
      dto,
    );
    return BaseResponseDto.success(
      new BrandAiConnectionsResponseDto(
        items.map(AiConnectionItemDto.from),
        all ? AiConnectionListScope.ALL : AiConnectionListScope.OWN,
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Revoke an AI agent connection',
    description:
      "Own one always; another person's with access.policy write in the brand. Works at once.",
  })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({
    description: 'No such working connection the person may revoke',
  })
  @ApiForbiddenResponse({ description: 'Not a member of the brand' })
  async revoke(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @TokenPayload() user: TokenPayloadDto,
  ): Promise<void> {
    if (!this.access.isMember(user, brandId)) throw new ForbiddenException();
    await this.connections.revokeInBrand(
      brandId,
      id,
      this.access.canManageAll(user, brandId) ? null : user.sub,
    );
  }
}
