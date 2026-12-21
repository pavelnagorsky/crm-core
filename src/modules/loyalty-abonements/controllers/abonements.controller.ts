import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { XlsxUtils } from '../../../shared/xlsx/xlsx.utils.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read, Write } from '../../access/utils/permission.js';
import { auditActorFromToken } from '../../audit/utils/audit-actor-from-token.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { DashboardRangeDto } from '../../dashboard/dto/dashboard-range.dto.js';
import { CertificateEntriesRequestDto } from '../../loyalty-certificates/dto/certificate-entries-request.dto.js';
import { ExtendCertificateDto } from '../../loyalty-certificates/dto/extend-certificate.dto.js';
import { LoyaltyEntryDto } from '../../loyalty-certificates/dto/loyalty-entry.dto.js';
import { LoyaltyEntrySearchResponseDto } from '../../loyalty-certificates/dto/loyalty-entry-search-response.dto.js';
import { AbonementExportRequestDto } from '../dto/abonement-export-request.dto.js';
import { AbonementListItemDto } from '../dto/abonement-list-item.dto.js';
import { AbonementOperationDto } from '../dto/abonement-operation.dto.js';
import { AbonementRefundPreviewDto } from '../dto/abonement-refund-preview.dto.js';
import { RefundSplitDto } from '../../payments/dto/refund-split.dto.js';
import { RefundSplitRequestDto } from '../../payments/dto/refund-split-request.dto.js';
import { AbonementReleasePreviewRequestDto } from '../dto/abonement-release-preview-request.dto.js';
import { AbonementReleasePreviewDto } from '../dto/abonement-release-preview.dto.js';
import { AbonementSearchResponseDto } from '../dto/abonement-search-response.dto.js';
import { AbonementSearchDto } from '../dto/abonement-search.dto.js';
import { AbonementSummaryDto } from '../dto/abonement-summary.dto.js';
import { AbonementDto } from '../dto/abonement.dto.js';
import { ChangeAbonementClientDto } from '../dto/change-abonement-client.dto.js';
import { EndAbonementFreezeDto } from '../dto/end-abonement-freeze.dto.js';
import { FreezeAbonementDto } from '../dto/freeze-abonement.dto.js';
import { RefundAbonementDto } from '../dto/refund-abonement.dto.js';
import { WriteOffAbonementDto } from '../dto/write-off-abonement.dto.js';
import { AbonementExportService } from '../services/abonement-export.service.js';
import { AbonementOperationsService } from '../services/abonement-operations.service.js';
import { AbonementReadService } from '../services/abonement-read.service.js';

/** Sold abonements of a brand (docs/loyalty-stage3-api.md, section 7). */
@ApiTags('Loyalty')
@Controller('brands/:brandId/abonements')
export class AbonementsController {
  constructor(
    private readonly reads: AbonementReadService,
    private readonly operations: AbonementOperationsService,
    private readonly exports: AbonementExportService,
  ) {}

  @ApiOperation({
    summary: 'Search abonements',
    description:
      'Search: the number, the name or phone of the client. status EXPIRING: ACTIVE with at most 14 days left; NOT_STARTED: the term has not started; FROZEN: a freeze over today.',
  })
  @ApiOkResponse({ type: ApiResponse(AbonementSearchResponseDto) })
  @Permissions(Read(Claim.LOYALTY))
  @Get()
  async list(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Query() dto: AbonementSearchDto,
  ): Promise<BaseResponseDto<AbonementSearchResponseDto>> {
    const { items, totalItems, reserved, now } = await this.reads.search(
      brandId,
      dto,
      dto,
    );
    return BaseResponseDto.success(
      new AbonementSearchResponseDto(
        items.map((row) => AbonementListItemDto.fromView({ row, reserved, now })),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @ApiOperation({ summary: 'Export abonements as XLSX' })
  @ApiProduces(XlsxUtils.mimeType)
  @ApiOkResponse({ description: 'File stream' })
  @Permissions(Read(Claim.LOYALTY))
  @Get('export')
  async export(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Query() dto: AbonementExportRequestDto,
    @Res({ passthrough: true })
    res: { setHeader: (name: string, value: string) => void },
  ): Promise<StreamableFile> {
    const { stream, filename } = await this.exports.file(brandId, dto);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return new StreamableFile(stream, { type: XlsxUtils.mimeType });
  }

  @ApiOperation({
    summary: 'Get the abonements summary',
    description:
      'As of now: visits left and their money, active and not started, frozen today, free visits ending by the end of this month (brand zone). The period is not used. 400 when the locations of the brand differ in currency or zone.',
  })
  @ApiOkResponse({ type: ApiResponse(AbonementSummaryDto) })
  @Permissions(Read(Claim.LOYALTY))
  @Get('summary')
  async summary(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Query() dto: DashboardRangeDto,
  ): Promise<BaseResponseDto<AbonementSummaryDto>> {
    return BaseResponseDto.success(
      AbonementSummaryDto.fromView(await this.reads.summary(brandId, dto)),
    );
  }

  @ApiOperation({ summary: 'Get an abonement' })
  @ApiOkResponse({ type: ApiResponse(AbonementDto) })
  @ApiNotFoundResponse({ description: 'ABONEMENT_NOT_FOUND' })
  @Permissions(Read(Claim.LOYALTY))
  @Get(':id')
  async findById(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<BaseResponseDto<AbonementDto>> {
    return BaseResponseDto.success(
      AbonementDto.fromView(await this.reads.detail(brandId, id)),
    );
  }

  @ApiOperation({
    summary: 'List the journal of an abonement',
    description: 'Newest line first.',
  })
  @ApiOkResponse({ type: ApiResponse(LoyaltyEntrySearchResponseDto) })
  @ApiNotFoundResponse({ description: 'ABONEMENT_NOT_FOUND' })
  @Permissions(Read(Claim.LOYALTY))
  @Get(':id/entries')
  async entries(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() dto: CertificateEntriesRequestDto,
  ): Promise<BaseResponseDto<LoyaltyEntrySearchResponseDto>> {
    const { items, totalItems } = await this.reads.entries(brandId, id, dto);
    return BaseResponseDto.success(
      new LoyaltyEntrySearchResponseDto(
        items.map(LoyaltyEntryDto.fromView),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @ApiOperation({
    summary: 'Preview the bookings an abonement operation releases',
    description:
      'Future bookings the operation would take off the abonement. FREEZE: bookings on the days from..to (both required); TRANSFER and REFUND: all future bookings (PENDING and CONFIRMED from today).',
  })
  @ApiOkResponse({ type: ApiResponse(AbonementReleasePreviewDto) })
  @ApiBadRequestResponse({ description: 'VALIDATION_ERROR: FREEZE without from or to.' })
  @ApiNotFoundResponse({ description: 'ABONEMENT_NOT_FOUND' })
  @Permissions(Read(Claim.LOYALTY))
  @Get(':id/release-preview')
  async releasePreview(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() dto: AbonementReleasePreviewRequestDto,
  ): Promise<BaseResponseDto<AbonementReleasePreviewDto>> {
    return BaseResponseDto.success(
      AbonementReleasePreviewDto.fromItems(
        await this.operations.releasePreview(brandId, id, dto),
      ),
    );
  }

  @ApiOperation({
    summary: 'Freeze an abonement',
    description:
      'The last day moves later by the freeze days (a FREEZE line); bookings on its days leave the abonement (releasedBookings).',
  })
  @ApiOkResponse({ type: ApiResponse(AbonementOperationDto) })
  @ApiBadRequestResponse({ description: 'VALIDATION_ERROR { field: startDate | endDate }' })
  @ApiConflictResponse({
    description:
      'ABONEMENT_CLOSED, ABONEMENT_NOT_STARTED, ABONEMENT_FREEZE_DISABLED, ABONEMENT_FREEZE_OVERLAP, ABONEMENT_FREEZE_LIMIT { usedTimes, maxTimes }, ABONEMENT_FREEZE_DAYS_LIMIT { usedDays, maxDays, left }',
  })
  @Permissions(Write(Claim.LOYALTY))
  @Post(':id/freezes')
  @HttpCode(HttpStatus.OK)
  async freeze(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: FreezeAbonementDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<AbonementOperationDto>> {
    return BaseResponseDto.success(
      AbonementOperationDto.fromResult(
        await this.operations.freeze(brandId, id, dto, auditActorFromToken(token, brandId)),
      ),
    );
  }

  @ApiOperation({
    summary: 'End an abonement freeze',
    description:
      'Ends the freeze early, or cancels it before it began. endDate = the day before the start cancels a freeze that has not begun (0 days, not counted in the limits). The last day moves back by the days not used; released bookings do not come back.',
  })
  @ApiOkResponse({ type: ApiResponse(AbonementOperationDto) })
  @ApiBadRequestResponse({ description: 'VALIDATION_ERROR { field: endDate }' })
  @ApiNotFoundResponse({ description: 'ABONEMENT_NOT_FOUND (also an unknown freeze)' })
  @ApiConflictResponse({ description: 'ABONEMENT_CLOSED' })
  @Permissions(Write(Claim.LOYALTY))
  @Post(':id/freezes/:freezeId/end')
  @HttpCode(HttpStatus.OK)
  async endFreeze(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('freezeId', ParseUUIDPipe) freezeId: string,
    @Body() dto: EndAbonementFreezeDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<AbonementOperationDto>> {
    return BaseResponseDto.success(
      AbonementOperationDto.fromResult(
        await this.operations.endFreeze(
          brandId,
          id,
          freezeId,
          dto,
          auditActorFromToken(token, brandId),
        ),
      ),
    );
  }

  @ApiOperation({
    summary: 'Transfer an abonement to another client',
    description:
      'Only to a client of the same brand. Visits, term and freezes go with it; its future bookings stay with the previous client and leave the abonement (releasedBookings). The same client changes nothing.',
  })
  @ApiOkResponse({ type: ApiResponse(AbonementOperationDto) })
  @ApiNotFoundResponse({ description: 'ABONEMENT_NOT_FOUND, or the client is not found' })
  @ApiConflictResponse({ description: 'ABONEMENT_CLOSED: USED, EXPIRED or VOIDED' })
  @Permissions(Write(Claim.LOYALTY))
  @Patch(':id/client')
  async changeClient(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangeAbonementClientDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<AbonementOperationDto>> {
    return BaseResponseDto.success(
      AbonementOperationDto.fromResult(
        await this.operations.changeClient(brandId, id, dto, auditActorFromToken(token, brandId)),
      ),
    );
  }

  @ApiOperation({
    summary: 'Extend an abonement',
    description:
      'Not before today, at most 3 years ahead. An expired abonement gets back the visits that burnt and becomes ACTIVE.',
  })
  @ApiOkResponse({ type: ApiResponse(AbonementOperationDto) })
  @ApiBadRequestResponse({
    description: 'CERTIFICATE_EXTEND_NOT_LATER; VALIDATION_ERROR { field: validUntil }: more than 3 years ahead.',
  })
  @ApiConflictResponse({ description: 'ABONEMENT_NOT_STARTED, ABONEMENT_CLOSED (VOIDED)' })
  @Permissions(Write(Claim.LOYALTY_MANAGE))
  @Post(':id/extend')
  @HttpCode(HttpStatus.OK)
  async extend(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ExtendCertificateDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<AbonementOperationDto>> {
    return BaseResponseDto.success(
      AbonementOperationDto.fromResult(
        await this.operations.extend(brandId, id, dto, auditActorFromToken(token, brandId)),
      ),
    );
  }

  @ApiOperation({
    summary: 'Write off abonement visits',
    description:
      'Written off by hand. A WRITE_OFF line at the visit price of the counter. Only free visits (balance less those held by bookings). A retry with the same idempotencyKey writes nothing.',
  })
  @ApiOkResponse({ type: ApiResponse(AbonementOperationDto) })
  @ApiBadRequestResponse({ description: 'VALIDATION_ERROR { field: counterId }' })
  @ApiConflictResponse({ description: 'ABONEMENT_NOT_ENOUGH_VISITS { free }, ABONEMENT_CLOSED' })
  @Permissions(Write(Claim.LOYALTY_MANAGE))
  @Post(':id/write-off')
  @HttpCode(HttpStatus.OK)
  async writeOff(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: WriteOffAbonementDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<AbonementOperationDto>> {
    return BaseResponseDto.success(
      AbonementOperationDto.fromResult(
        await this.operations.writeOff(brandId, id, dto, auditActorFromToken(token, brandId)),
      ),
    );
  }

  @ApiOperation({
    summary: 'Preview an abonement refund',
    description: 'What the refund offers.',
  })
  @ApiOkResponse({ type: ApiResponse(AbonementRefundPreviewDto) })
  @ApiNotFoundResponse({ description: 'ABONEMENT_NOT_FOUND' })
  @Permissions(Write(Claim.LOYALTY_MANAGE))
  @Get(':id/refund-preview')
  async refundPreview(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<BaseResponseDto<AbonementRefundPreviewDto>> {
    return BaseResponseDto.success(
      AbonementRefundPreviewDto.fromView(await this.operations.refundPreview(brandId, id)),
    );
  }

  @ApiOperation({
    summary: 'Preview the refund split of an abonement',
    description:
      'How the refund would go back. The split of the amount by how the sale order was paid, the same as the refund makes: certificates, then card up to the card paid net of card refunds, then cash, for the part the payment marks cover; unmarkedAmount is the rest, which goes back with no journal record. parts are empty and the amounts null where the sale location does not track payments.',
  })
  @ApiOkResponse({ type: ApiResponse(RefundSplitDto) })
  @ApiNotFoundResponse({ description: 'ABONEMENT_NOT_FOUND' })
  @Permissions(Write(Claim.LOYALTY_MANAGE))
  @Get(':id/refund-split')
  async refundSplit(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: RefundSplitRequestDto,
  ): Promise<BaseResponseDto<RefundSplitDto>> {
    return BaseResponseDto.success(
      RefundSplitDto.fromPreview(
        await this.operations.refundSplit(brandId, id, query.amount),
      ),
    );
  }

  @ApiOperation({
    summary: 'Refund an abonement',
    description:
      'Closes the abonement with or without money back. A VOID line for what is left (USED and EXPIRED too: a zero VOID). The amount above 0 is written on the VOID line with payment tracking on or off; where the sale location tracks payments it is also a REFUND of the sale order, split by how the sale was paid (GET refund-split), for the part the payment marks cover; the rest goes back unmarked, with no journal record. Capped by the price only, never by the marks. The seller commission goes down by the same share. Future bookings leave the abonement. Cannot be undone; VOIDED already returns 200 without changes.',
  })
  @ApiOkResponse({ type: ApiResponse(AbonementOperationDto) })
  @ApiBadRequestResponse({ description: 'PAYMENT_DATE_INVALID' })
  @ApiConflictResponse({
    description:
      'ABONEMENT_REFUND_EXCEEDS_PRICE { price }; PAYMENT_IDEMPOTENCY_CONFLICT (tracked payments only).',
  })
  @Permissions(Write(Claim.LOYALTY_MANAGE))
  @Post(':id/refund')
  @HttpCode(HttpStatus.OK)
  async refund(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RefundAbonementDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<AbonementOperationDto>> {
    return BaseResponseDto.success(
      AbonementOperationDto.fromResult(
        await this.operations.refund(brandId, id, dto, auditActorFromToken(token, brandId)),
      ),
    );
  }
}
