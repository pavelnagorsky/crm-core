import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiResponseArray } from '../../../shared/dto/api-response-array.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read } from '../../access/utils/permission.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { CertificateListItemDto } from '../dto/certificate-list-item.dto.js';
import { CertificateReadService } from '../services/certificate-read.service.js';

@ApiTags('Loyalty')
@Controller('brands/:brandId/clients/:clientId/certificates')
export class ClientCertificatesController {
  constructor(private readonly reads: CertificateReadService) {}

  @ApiOperation({
    summary: 'List the gift certificates of a client',
    description:
      'All statuses: ACTIVE first by last valid day, then the rest by sale, newest first. For the client card, the booking window and the payment window.',
  })
  @ApiOkResponse({ type: ApiResponseArray(CertificateListItemDto) })
  @ApiNotFoundResponse({ description: 'Client not found' })
  @Permissions(Read(Claim.CLIENT))
  @Get()
  async list(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('clientId', ParseUUIDPipe) clientId: string,
  ): Promise<BaseResponseDto<CertificateListItemDto[]>> {
    const { items, now } = await this.reads.forClient(brandId, clientId);
    return BaseResponseDto.success(
      items.map((row) => CertificateListItemDto.fromRow(row, now)),
    );
  }
}
