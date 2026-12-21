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
import { AbonementServiceMatchDto } from '../dto/abonement-service-match.dto.js';
import { AbonementServiceMatchesRequestDto } from '../dto/abonement-service-matches-request.dto.js';
import { AbonementTemplateImpactDto } from '../dto/abonement-template-impact.dto.js';
import { AbonementTemplateDto } from '../dto/abonement-template.dto.js';
import { CertificateTemplateListRequestDto } from '../dto/certificate-template-list-request.dto.js';
import { SaveAbonementTemplateDto } from '../dto/save-abonement-template.dto.js';
import { AbonementTemplatesService } from '../services/abonement-templates.service.js';

const SAVE_ERRORS =
  'VALIDATION_ERROR: [{ field, error }] for name, price, visits, lines, services (active services of the brand), priceLevelIds, validity, start and freeze. ABONEMENT_LEVEL_MISSING { locationId }: a composition location without a level. ABONEMENT_LEVEL_OUTSIDE_COMPOSITION { priceLevelId }.';

@ApiTags('Loyalty')
@Controller('brands/:brandId/abonement-templates')
export class AbonementTemplatesController {
  constructor(private readonly templates: AbonementTemplatesService) {}

  @ApiOperation({ summary: 'List abonement templates' })
  @ApiOkResponse({ type: ApiResponseArray(AbonementTemplateDto) })
  @Permissions(Read(Claim.LOYALTY))
  @Get()
  async list(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Query() dto: CertificateTemplateListRequestDto,
  ): Promise<BaseResponseDto<AbonementTemplateDto[]>> {
    const views = await this.templates.list(
      brandId,
      dto.includeOffSale ?? true,
    );
    return BaseResponseDto.success(views.map(AbonementTemplateDto.fromView));
  }

  @ApiOperation({
    summary: 'Find matching services for an abonement template',
    description:
      'Services of a location with the same titles. A hint for adding a location: the template saves explicit ids.',
  })
  @ApiOkResponse({ type: ApiResponseArray(AbonementServiceMatchDto) })
  @ApiNotFoundResponse({ description: 'Location not found' })
  @Permissions(Write(Claim.LOYALTY_SETTINGS))
  @Get('service-matches')
  async serviceMatches(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Query() dto: AbonementServiceMatchesRequestDto,
  ): Promise<BaseResponseDto<AbonementServiceMatchDto[]>> {
    const matches = await this.templates.serviceMatches(
      brandId,
      dto.serviceIds,
      dto.locationId,
    );
    return BaseResponseDto.success(
      matches.map(AbonementServiceMatchDto.fromMatch),
    );
  }

  @ApiOperation({ summary: 'Create an abonement template' })
  @ApiCreatedResponse({ type: ApiResponse(AbonementTemplateDto) })
  @ApiBadRequestResponse({ description: SAVE_ERRORS })
  @ApiConflictResponse({
    description:
      'LOYALTY_CURRENCY_MIXED: locations of the brand use different currencies.',
  })
  @Permissions(Write(Claim.LOYALTY_SETTINGS))
  @Post()
  async create(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: SaveAbonementTemplateDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<AbonementTemplateDto>> {
    const view = await this.templates.create(
      brandId,
      dto,
      auditActorFromToken(token, brandId),
    );
    return BaseResponseDto.success(AbonementTemplateDto.fromView(view));
  }

  @ApiOperation({
    summary: 'Update an abonement template',
    description:
      'Sold abonements keep their price, visits and term. What the save takes out stops selling and stays with sold abonements; what it adds works for them at once.',
  })
  @ApiOkResponse({ type: ApiResponse(AbonementTemplateDto) })
  @ApiBadRequestResponse({ description: SAVE_ERRORS })
  @ApiNotFoundResponse({ description: 'Template not found' })
  @ApiConflictResponse({
    description:
      'ABONEMENT_TEMPLATE_MODE_LOCKED: another counter mode after the first sale.',
  })
  @Permissions(Write(Claim.LOYALTY_SETTINGS))
  @Put(':templateId')
  async update(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('templateId', ParseUUIDPipe) templateId: string,
    @Body() dto: SaveAbonementTemplateDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<AbonementTemplateDto>> {
    const view = await this.templates.update(
      brandId,
      templateId,
      dto,
      auditActorFromToken(token, brandId),
    );
    return BaseResponseDto.success(AbonementTemplateDto.fromView(view));
  }

  @ApiOperation({
    summary: 'Preview the impact of an abonement template change',
    description:
      'How many sold abonements keep what a save would take out. Checks the body like PUT and saves nothing. Does not block the save.',
  })
  @ApiOkResponse({ type: ApiResponse(AbonementTemplateImpactDto) })
  @ApiBadRequestResponse({ description: SAVE_ERRORS })
  @ApiNotFoundResponse({ description: 'Template not found' })
  @ApiConflictResponse({ description: 'ABONEMENT_TEMPLATE_MODE_LOCKED.' })
  @Permissions(Write(Claim.LOYALTY_SETTINGS))
  @Post(':templateId/impact')
  @HttpCode(HttpStatus.OK)
  async impact(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('templateId', ParseUUIDPipe) templateId: string,
    @Body() dto: SaveAbonementTemplateDto,
  ): Promise<BaseResponseDto<AbonementTemplateImpactDto>> {
    const result = new AbonementTemplateImpactDto();
    result.keptByAccounts = await this.templates.impact(
      brandId,
      templateId,
      dto,
    );
    return BaseResponseDto.success(result);
  }

  @ApiOperation({ summary: 'Delete an abonement template' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'Template not found' })
  @ApiConflictResponse({
    description:
      'ABONEMENT_TEMPLATE_IN_USE: abonements of the template were sold; take it off sale instead.',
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
