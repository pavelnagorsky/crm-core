import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponseArray } from '../../../shared/dto/api-response-array.dto.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read, Write } from '../../access/utils/permission.js';
import { auditActorFromToken } from '../../audit/utils/audit-actor-from-token.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { CertificateTemplateListRequestDto } from '../dto/certificate-template-list-request.dto.js';
import { CertificateTemplateDto } from '../dto/certificate-template.dto.js';
import { SaveCertificateTemplateDto } from '../dto/save-certificate-template.dto.js';
import { CertificateTemplatesService } from '../services/certificate-templates.service.js';

const SAVE_ERRORS =
  'CERTIFICATE_SCOPE_EMPTY: neither services nor products. VALIDATION_ERROR: [{ field, error }] for amounts, validity, name, terms, locationIds (active locations of the brand).';

@ApiTags('Loyalty')
@Controller('brands/:brandId/certificate-templates')
export class CertificateTemplatesController {
  constructor(private readonly templates: CertificateTemplatesService) {}

  @ApiOperation({ summary: 'List gift certificate templates of the brand' })
  @ApiOkResponse({ type: ApiResponseArray(CertificateTemplateDto) })
  @Permissions(Read(Claim.LOYALTY))
  @Get()
  async list(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Query() dto: CertificateTemplateListRequestDto,
  ): Promise<BaseResponseDto<CertificateTemplateDto[]>> {
    const views = await this.templates.list(
      brandId,
      dto.includeOffSale ?? true,
    );
    return BaseResponseDto.success(views.map(CertificateTemplateDto.fromView));
  }

  @ApiOperation({ summary: 'Create a gift certificate template' })
  @ApiCreatedResponse({ type: ApiResponse(CertificateTemplateDto) })
  @ApiBadRequestResponse({ description: SAVE_ERRORS })
  @ApiConflictResponse({
    description:
      'CERTIFICATE_CURRENCY_MIXED: locations of the brand use different currencies.',
  })
  @Permissions(Write(Claim.LOYALTY_SETTINGS))
  @Post()
  async create(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: SaveCertificateTemplateDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<CertificateTemplateDto>> {
    const view = await this.templates.create(
      brandId,
      dto,
      auditActorFromToken(token, brandId),
    );
    return BaseResponseDto.success(CertificateTemplateDto.fromView(view));
  }

  @ApiOperation({
    summary: 'Update a gift certificate template',
    description: 'Sold certificates keep the terms they were sold with.',
  })
  @ApiOkResponse({ type: ApiResponse(CertificateTemplateDto) })
  @ApiBadRequestResponse({ description: SAVE_ERRORS })
  @ApiNotFoundResponse({ description: 'Template not found' })
  @Permissions(Write(Claim.LOYALTY_SETTINGS))
  @Put(':templateId')
  async update(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('templateId', ParseUUIDPipe) templateId: string,
    @Body() dto: SaveCertificateTemplateDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<CertificateTemplateDto>> {
    const view = await this.templates.update(
      brandId,
      templateId,
      dto,
      auditActorFromToken(token, brandId),
    );
    return BaseResponseDto.success(CertificateTemplateDto.fromView(view));
  }

  @ApiOperation({ summary: 'Delete a gift certificate template' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'Template not found' })
  @ApiConflictResponse({
    description:
      'CERTIFICATE_TEMPLATE_IN_USE: certificates of the template were sold; take it off sale instead.',
  })
  @Permissions(Write(Claim.LOYALTY_SETTINGS))
  @Delete(':templateId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('templateId', ParseUUIDPipe) templateId: string,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<void> {
    await this.templates.delete(
      brandId,
      templateId,
      auditActorFromToken(token, brandId),
    );
  }
}
