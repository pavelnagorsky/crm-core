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
import { CertificateEntriesRequestDto } from '../dto/certificate-entries-request.dto.js';
import { CertificateExportRequestDto } from '../dto/certificate-export-request.dto.js';
import { CertificateListItemDto } from '../dto/certificate-list-item.dto.js';
import { CertificateSearchDto } from '../dto/certificate-search.dto.js';
import { CertificateSearchResponseDto } from '../dto/certificate-search-response.dto.js';
import { CertificateSummaryDto } from '../dto/certificate-summary.dto.js';
import { CertificateDto } from '../dto/certificate.dto.js';
import { ChangeCertificateClientDto } from '../dto/change-certificate-client.dto.js';
import { ExtendCertificateDto } from '../dto/extend-certificate.dto.js';
import { LoyaltyEntryDto } from '../dto/loyalty-entry.dto.js';
import { LoyaltyEntrySearchResponseDto } from '../dto/loyalty-entry-search-response.dto.js';
import { VoidCertificateDto } from '../dto/void-certificate.dto.js';
import { RefundSplitDto } from '../../payments/dto/refund-split.dto.js';
import { RefundSplitRequestDto } from '../../payments/dto/refund-split-request.dto.js';
import { CertificateExportService } from '../services/certificate-export.service.js';
import { CertificateOperationsService } from '../services/certificate-operations.service.js';
import { CertificateReadService } from '../services/certificate-read.service.js';

@ApiTags('Loyalty')
@Controller('brands/:brandId/certificates')
export class CertificatesController {
  constructor(
    private readonly reads: CertificateReadService,
    private readonly operations: CertificateOperationsService,
    private readonly exports: CertificateExportService,
  ) {}

  @ApiOperation({
    summary: 'Search gift certificates',
    description:
      'Across the whole brand. Search: the code (any case, with or without a hyphen), the number, the name or phone of the client of the certificate. status EXPIRING: ACTIVE with at most 14 days left.',
  })
  @ApiOkResponse({ type: ApiResponse(CertificateSearchResponseDto) })
  @Permissions(Read(Claim.LOYALTY))
  @Get()
  async list(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Query() dto: CertificateSearchDto,
  ): Promise<BaseResponseDto<CertificateSearchResponseDto>> {
    const { items, totalItems, now } = await this.reads.search(brandId, dto, dto);
    return BaseResponseDto.success(
      new CertificateSearchResponseDto(
        items.map((row) => CertificateListItemDto.fromRow(row, now)),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @ApiOperation({ summary: 'Export gift certificates as XLSX' })
  @ApiProduces(XlsxUtils.mimeType)
  @ApiOkResponse({ description: 'File stream' })
  @Permissions(Read(Claim.LOYALTY))
  @Get('export')
  async export(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Query() dto: CertificateExportRequestDto,
    @Res({ passthrough: true })
    res: { setHeader: (name: string, value: string) => void },
  ): Promise<StreamableFile> {
    const { stream, filename } = await this.exports.file(brandId, dto);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return new StreamableFile(stream, { type: XlsxUtils.mimeType });
  }

  @ApiOperation({
    summary: 'Get the gift certificates summary',
    description:
      'The balance now across the brand, and the sales, redemptions and expiries of the period. The comparison with the previous period is ignored. 400 when the locations of the brand differ in currency or zone.',
  })
  @ApiOkResponse({ type: ApiResponse(CertificateSummaryDto) })
  @Permissions(Read(Claim.LOYALTY))
  @Get('summary')
  async summary(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Query() dto: DashboardRangeDto,
  ): Promise<BaseResponseDto<CertificateSummaryDto>> {
    return BaseResponseDto.success(
      CertificateSummaryDto.fromView(await this.reads.summary(brandId, dto)),
    );
  }

  @ApiOperation({ summary: 'Get a gift certificate' })
  @ApiOkResponse({ type: ApiResponse(CertificateDto) })
  @ApiNotFoundResponse({ description: 'CERTIFICATE_NOT_FOUND' })
  @Permissions(Read(Claim.LOYALTY))
  @Get(':id')
  async findById(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<BaseResponseDto<CertificateDto>> {
    return BaseResponseDto.success(
      CertificateDto.fromView(await this.reads.detail(brandId, id)),
    );
  }

  @ApiOperation({
    summary: 'List the balance journal of a gift certificate',
    description: 'Newest line first.',
  })
  @ApiOkResponse({ type: ApiResponse(LoyaltyEntrySearchResponseDto) })
  @ApiNotFoundResponse({ description: 'CERTIFICATE_NOT_FOUND' })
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
    summary: 'Change the client of a gift certificate',
    description:
      'Links the certificate to another client of the brand, or removes the link. A CLIENT_LINKED line with the reason, an audit entry, no notice. The same client again changes nothing.',
  })
  @ApiOkResponse({ type: ApiResponse(CertificateDto) })
  @ApiNotFoundResponse({ description: 'CERTIFICATE_NOT_FOUND, or the client is not found' })
  @ApiConflictResponse({ description: 'CERTIFICATE_VOIDED' })
  @Permissions(Write(Claim.LOYALTY))
  @Patch(':id/client')
  async changeClient(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangeCertificateClientDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<CertificateDto>> {
    const view = await this.operations.changeClient(
      brandId,
      id,
      dto,
      auditActorFromToken(token, brandId),
    );
    return BaseResponseDto.success(CertificateDto.fromView(view));
  }

  @ApiOperation({
    summary: 'Extend a gift certificate',
    description:
      'Allowed for ACTIVE, USED and EXPIRED. An expired certificate gets back the balance that burnt after its last extension and becomes ACTIVE.',
  })
  @ApiOkResponse({ type: ApiResponse(CertificateDto) })
  @ApiBadRequestResponse({
    description:
      'CERTIFICATE_EXTEND_NOT_LATER: not later than the current day, or before today. VALIDATION_ERROR { field: validUntil }: more than 3 years from today.',
  })
  @ApiConflictResponse({ description: 'CERTIFICATE_VOIDED' })
  @Permissions(Write(Claim.LOYALTY_MANAGE))
  @Post(':id/extend')
  @HttpCode(HttpStatus.OK)
  async extend(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ExtendCertificateDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<CertificateDto>> {
    const view = await this.operations.extend(
      brandId,
      id,
      dto,
      auditActorFromToken(token, brandId),
    );
    return BaseResponseDto.success(CertificateDto.fromView(view));
  }

  @ApiOperation({
    summary: 'Preview the refund split of a gift certificate',
    description:
      'How a refund at the void would go back. The split of the amount by how the sale order was paid, the same as the void makes: certificates, then card up to the card paid net of card refunds, then cash, for the part the payment marks cover; unmarkedAmount is the rest, which goes back with no journal record. parts are empty and the amounts null where the sale location does not track payments.',
  })
  @ApiOkResponse({ type: ApiResponse(RefundSplitDto) })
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
    summary: 'Void a gift certificate',
    description:
      'With an optional refund of money. A VOID line for the whole balance; it cannot be undone. A refund works with payment tracking on or off: its amount is written on the VOID line (refundAmount), dated the refund day, and counts in revenue. Where the sale location tracks payments the refund also becomes a REFUND of the sale order at the sale location, in the same transaction, with the void reason and the same date, split by how the sale was paid (GET refund-split), for the part the payment marks cover; the rest goes back unmarked, with no journal record. Capped by the balance only, never by the marks. A void that was done already returns 200 without changes.',
  })
  @ApiOkResponse({ type: ApiResponse(CertificateDto) })
  @ApiBadRequestResponse({
    description:
      'PAYMENT_DATE_INVALID.',
  })
  @ApiConflictResponse({
    description:
      'CERTIFICATE_REFUND_EXCEEDS_BALANCE { balance }; PAYMENT_IDEMPOTENCY_CONFLICT (tracked payments only).',
  })
  @Permissions(Write(Claim.LOYALTY_MANAGE))
  @Post(':id/void')
  @HttpCode(HttpStatus.OK)
  async void(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VoidCertificateDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<CertificateDto>> {
    const view = await this.operations.void(
      brandId,
      id,
      dto,
      auditActorFromToken(token, brandId),
    );
    return BaseResponseDto.success(CertificateDto.fromView(view));
  }
}
