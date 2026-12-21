import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Put,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read, Write } from '../../access/utils/permission.js';
import { auditActorFromToken } from '../../audit/utils/audit-actor-from-token.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { AbonementSettingsDto } from '../dto/abonement-settings.dto.js';
import { AbonementTemplatesService } from '../services/abonement-templates.service.js';

@ApiTags('Loyalty')
@Controller('brands/:brandId/abonement-settings')
export class AbonementSettingsController {
  constructor(private readonly templates: AbonementTemplatesService) {}

  @ApiOperation({ summary: 'Get the abonement settings of a brand' })
  @ApiOkResponse({ type: ApiResponse(AbonementSettingsDto) })
  @Permissions(Read(Claim.LOYALTY))
  @Get()
  async get(
    @Param('brandId', ParseUUIDPipe) brandId: string,
  ): Promise<BaseResponseDto<AbonementSettingsDto>> {
    const dto = new AbonementSettingsDto();
    dto.noShowWritesOff = await this.templates.getNoShowWritesOff(brandId);
    return BaseResponseDto.success(dto);
  }

  @ApiOperation({ summary: 'Save the abonement settings of a brand' })
  @ApiOkResponse({ type: ApiResponse(AbonementSettingsDto) })
  @Permissions(Write(Claim.LOYALTY_SETTINGS))
  @Put()
  async update(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() body: AbonementSettingsDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<AbonementSettingsDto>> {
    const dto = new AbonementSettingsDto();
    dto.noShowWritesOff = await this.templates.setNoShowWritesOff(
      brandId,
      body.noShowWritesOff,
      auditActorFromToken(token, brandId),
    );
    return BaseResponseDto.success(dto);
  }
}
