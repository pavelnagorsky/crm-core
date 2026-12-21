import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiResponseArray } from '../../../shared/dto/api-response-array.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Write } from '../../access/utils/permission.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { CertificateTemplateDto } from '../dto/certificate-template.dto.js';
import { CertificateTemplatesService } from '../services/certificate-templates.service.js';

@ApiTags('Loyalty')
@Controller('locations/:locationId/certificate-templates')
export class LocationCertificateTemplatesController {
  constructor(private readonly templates: CertificateTemplatesService) {}

  @ApiOperation({
    summary: 'List gift certificate templates on sale at a location',
    description: 'For the new sale form: onSale = true and valid at this location.',
  })
  @ApiOkResponse({ type: ApiResponseArray(CertificateTemplateDto) })
  @Permissions(Write(Claim.ORDER))
  @Get()
  async listForSale(
    @Param('locationId', ParseUUIDPipe) locationId: string,
  ): Promise<BaseResponseDto<CertificateTemplateDto[]>> {
    const views = await this.templates.listForSale(locationId);
    return BaseResponseDto.success(views.map(CertificateTemplateDto.fromView));
  }
}
