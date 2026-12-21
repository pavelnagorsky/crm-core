import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiResponseArray } from '../../../shared/dto/api-response-array.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read } from '../../access/utils/permission.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { AbonementListItemDto } from '../dto/abonement-list-item.dto.js';
import { AbonementReadService } from '../services/abonement-read.service.js';

@ApiTags('Loyalty')
@Controller('brands/:brandId/clients/:clientId/abonements')
export class ClientAbonementsController {
  constructor(private readonly reads: AbonementReadService) {}

  @ApiOperation({
    summary: 'List the abonements of a client',
    description:
      'All statuses: ACTIVE first by last day (a term not started by the latest day it can end), then the rest by sale, newest first. For the client card and the booking window.',
  })
  @ApiOkResponse({ type: ApiResponseArray(AbonementListItemDto) })
  @ApiNotFoundResponse({ description: 'Client not found' })
  @Permissions(Read(Claim.CLIENT))
  @Get()
  async list(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('clientId', ParseUUIDPipe) clientId: string,
  ): Promise<BaseResponseDto<AbonementListItemDto[]>> {
    const { items, reserved, now } = await this.reads.forClient(brandId, clientId);
    return BaseResponseDto.success(
      items.map((row) => AbonementListItemDto.fromView({ row, reserved, now })),
    );
  }
}
