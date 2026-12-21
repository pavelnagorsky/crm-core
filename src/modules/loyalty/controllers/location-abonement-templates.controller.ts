import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiResponseArray } from '../../../shared/dto/api-response-array.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Write } from '../../access/utils/permission.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { AbonementTemplateDto } from '../dto/abonement-template.dto.js';
import { AbonementTemplatesService } from '../services/abonement-templates.service.js';

@ApiTags('Loyalty')
@Controller('locations/:locationId/abonement-templates')
export class LocationAbonementTemplatesController {
  constructor(private readonly templates: AbonementTemplatesService) {}

  @ApiOperation({
    summary: 'List abonement templates on sale at a location',
    description:
      'For the new sale form: onSale = true with an active service in at least one location of the brand. Any location of the brand sells them; visit prices are the ones of this location.',
  })
  @ApiOkResponse({ type: ApiResponseArray(AbonementTemplateDto) })
  @Permissions(Write(Claim.ORDER))
  @Get()
  async listForSale(
    @Param('locationId', ParseUUIDPipe) locationId: string,
  ): Promise<BaseResponseDto<AbonementTemplateDto[]>> {
    const views = await this.templates.listForSale(locationId);
    return BaseResponseDto.success(views.map(AbonementTemplateDto.fromView));
  }
}
