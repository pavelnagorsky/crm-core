import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read } from '../../access/utils/permission.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { BonusEntriesRequestDto } from '../dto/bonus-entries-request.dto.js';
import { BonusEntrySearchResponseDto } from '../dto/bonus-entry-search-response.dto.js';
import { BonusEntryDto } from '../dto/bonus-entry.dto.js';
import { ClientBonusDto } from '../dto/client-bonus.dto.js';
import { BonusReadService } from '../services/bonus-read.service.js';

/** Bonuses and level of a client: the client card, the booking window (docs/loyalty-stage2-api.md, section 10). */
@ApiTags('Loyalty')
@Controller('brands/:brandId/clients/:clientId/bonus')
export class ClientBonusController {
  constructor(private readonly reads: BonusReadService) {}

  @ApiOperation({
    summary: 'Get the bonus account of a client',
    description: 'Balance and level.',
  })
  @ApiOkResponse({ type: ApiResponse(ClientBonusDto) })
  @ApiNotFoundResponse({ description: 'Client not found' })
  @Permissions(Read(Claim.CLIENT))
  @Get()
  async get(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('clientId', ParseUUIDPipe) clientId: string,
  ): Promise<BaseResponseDto<ClientBonusDto>> {
    return BaseResponseDto.success(ClientBonusDto.from(await this.reads.clientBonus(brandId, clientId)));
  }

  @ApiOperation({
    summary: 'List the bonus journal of a client',
    description: 'Newest line first.',
  })
  @ApiOkResponse({ type: ApiResponse(BonusEntrySearchResponseDto) })
  @ApiNotFoundResponse({ description: 'Client not found' })
  @Permissions(Read(Claim.CLIENT))
  @Get('entries')
  async entries(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('clientId', ParseUUIDPipe) clientId: string,
    @Query() dto: BonusEntriesRequestDto,
  ): Promise<BaseResponseDto<BonusEntrySearchResponseDto>> {
    const { items, totalItems } = await this.reads.entries(brandId, clientId, dto);
    return BaseResponseDto.success(
      new BonusEntrySearchResponseDto(
        items.map((view) => BonusEntryDto.from(view)),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }
}
