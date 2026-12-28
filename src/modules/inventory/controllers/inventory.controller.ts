import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { AcceptsHistoryDate } from '../../../shared/time/accepts-history-date.decorator.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read, Write } from '../../access/utils/permission.js';
import { ApiResponseArray } from '../../../shared/dto/api-response-array.dto.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { IdResponseDto } from '../../../shared/dto/id-response.dto.js';
import { XlsxUtils } from '../../../shared/xlsx/xlsx.utils.js';
import { assertPermission } from '../../access/utils/assert-permission.js';
import { auditActorFromToken } from '../../audit/utils/audit-actor-from-token.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { CreateInventoryDocumentDto } from '../dto/create-inventory-document.dto.js';
import { InventoryBalanceResponseDto } from '../dto/inventory-balance-response.dto.js';
import { InventoryCountSheetItemDto } from '../dto/inventory-count-sheet-item.dto.js';
import { InventoryCountSheetRequestDto } from '../dto/inventory-count-sheet-request.dto.js';
import { InventoryCountsRequestDto } from '../dto/inventory-counts-request.dto.js';
import { InventoryCountsResponseDto } from '../dto/inventory-counts-response.dto.js';
import { InventoryDocumentResponseDto } from '../dto/inventory-document-response.dto.js';
import { InventoryDocumentSearchRequestDto } from '../dto/inventory-document-search-request.dto.js';
import { InventoryDocumentSearchResponseDto } from '../dto/inventory-document-search-response.dto.js';
import { InventoryDocumentStatusCountResponseDto } from '../dto/inventory-document-status-count-response.dto.js';
import { InventoryDocumentStatusCountsRequestDto } from '../dto/inventory-document-status-counts-request.dto.js';
import { InventoryExportRequestDto } from '../export/dto/inventory-export-request.dto.js';
import { InventoryMovementExportRequestDto } from '../export/dto/inventory-movement-export-request.dto.js';
import { InventoryStatementExportRequestDto } from '../export/dto/inventory-statement-export-request.dto.js';
import { InventoryMovementResponseDto } from '../dto/inventory-movement-response.dto.js';
import { InventoryMovementSearchRequestDto } from '../dto/inventory-movement-search-request.dto.js';
import { InventoryMovementSearchResponseDto } from '../dto/inventory-movement-search-response.dto.js';
import { InventorySearchRequestDto } from '../dto/inventory-search-request.dto.js';
import { InventorySearchResponseDto } from '../dto/inventory-search-response.dto.js';
import { UpdateInventoryDocumentStatusDto } from '../dto/update-inventory-document-status.dto.js';
import { UpdateInventoryDocumentDto } from '../dto/update-inventory-document.dto.js';
import { InventoryFacade } from '../inventory.facade.js';
import { InventoryTurnoverExportRequestDto } from '../report/dto/inventory-turnover-export-request.dto.js';
import { InventoryTurnoverLineDto } from '../report/dto/inventory-turnover-line.dto.js';
import { InventoryTurnoverRequestDto } from '../report/dto/inventory-turnover-request.dto.js';
import { InventoryTurnoverSearchResponseDto } from '../report/dto/inventory-turnover-search-response.dto.js';
import { InventoryReportService } from '../report/services/inventory-report.service.js';
import { InventoryExportService } from '../export/services/inventory-export.service.js';

@ApiTags('Inventory')
@Controller('locations/:locationId/inventory')
export class InventoryController {
  constructor(
    private readonly inventory: InventoryFacade,
    private readonly reports: InventoryReportService,
    private readonly exports: InventoryExportService,
  ) {}

  @ApiOperation({ summary: 'Search inventory balances' })
  @ApiOkResponse({ type: ApiResponse(InventorySearchResponseDto) })
  @Permissions(Read(Claim.INVENTORY))
  @Get()
  async search(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: InventorySearchRequestDto,
  ): Promise<BaseResponseDto<InventorySearchResponseDto>> {
    const { items, totalItems } = await this.inventory.searchInventory(
      locationId,
      dto,
    );
    return BaseResponseDto.success(
      new InventorySearchResponseDto(
        items.map(InventoryBalanceResponseDto.fromEntity),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @ApiOperation({
    summary: 'Get the inventory count sheet',
    description:
      'Every product of the location with its stock. For "add all products" and "restock" in a document. Not paged, up to 2000 rows; more is 400 INVENTORY_COUNT_SHEET_TOO_LARGE.',
  })
  @ApiOkResponse({ type: ApiResponseArray(InventoryCountSheetItemDto) })
  @Permissions(Read(Claim.INVENTORY))
  @Get('count-sheet')
  async getCountSheet(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: InventoryCountSheetRequestDto,
  ): Promise<BaseResponseDto<InventoryCountSheetItemDto[]>> {
    return BaseResponseDto.success(
      (await this.inventory.countSheet(locationId, dto)).map(
        InventoryCountSheetItemDto.fromEntity,
      ),
    );
  }

  @ApiOperation({ summary: 'Get inventory counts' })
  @ApiOkResponse({ type: ApiResponse(InventoryCountsResponseDto) })
  @Permissions(Read(Claim.INVENTORY))
  @Get('counts')
  async getCounts(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: InventoryCountsRequestDto,
  ): Promise<BaseResponseDto<InventoryCountsResponseDto>> {
    return BaseResponseDto.success(
      InventoryCountsResponseDto.fromEntity(
        await this.inventory.getInventoryCounts(locationId, dto),
      ),
    );
  }

  @ApiOperation({ summary: 'Export inventory balances as XLSX' })
  @ApiProduces(XlsxUtils.mimeType)
  @ApiOkResponse({ description: 'File stream' })
  @Permissions(Read(Claim.INVENTORY_EXPORT))
  @Get('export')
  async exportBalances(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: InventoryExportRequestDto,
    @Res({ passthrough: true })
    res: { setHeader: (name: string, value: string) => void },
  ): Promise<StreamableFile> {
    const { stream, filename } = await this.exports.stream(locationId, dto);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return new StreamableFile(stream, { type: XlsxUtils.mimeType });
  }

  @ApiOperation({ summary: 'Search the inventory turnover statement' })
  @ApiOkResponse({ type: ApiResponse(InventoryTurnoverSearchResponseDto) })
  @Permissions(Read(Claim.INVENTORY))
  @Get('vedomost')
  async searchVedomost(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: InventoryTurnoverRequestDto,
  ): Promise<BaseResponseDto<InventoryTurnoverSearchResponseDto>> {
    const { items, totalItems, totals } = await this.reports.searchTurnover(
      locationId,
      dto,
    );
    return BaseResponseDto.success(
      new InventoryTurnoverSearchResponseDto(
        items.map(InventoryTurnoverLineDto.fromEntity),
        InventoryTurnoverLineDto.fromEntity(totals),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @ApiOperation({
    summary: 'Export the inventory statement as XLSX',
    description: 'For a manual count.',
  })
  @ApiProduces(XlsxUtils.mimeType)
  @ApiOkResponse({ description: 'File stream' })
  @Permissions(Read(Claim.INVENTORY_EXPORT))
  @Get('export/inventory-statement')
  async exportInventoryStatement(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: InventoryStatementExportRequestDto,
    @Res({ passthrough: true })
    res: { setHeader: (name: string, value: string) => void },
  ): Promise<StreamableFile> {
    const { stream, filename } = await this.exports.streamInventoryStatement(
      locationId,
      dto,
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return new StreamableFile(stream, { type: XlsxUtils.mimeType });
  }

  @ApiOperation({ summary: 'Export the inventory turnover statement as XLSX' })
  @ApiProduces(XlsxUtils.mimeType)
  @ApiOkResponse({ description: 'File stream' })
  @Permissions(Read(Claim.INVENTORY_EXPORT))
  @Get('export/vedomost')
  async exportVedomost(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: InventoryTurnoverExportRequestDto,
    @Res({ passthrough: true })
    res: { setHeader: (name: string, value: string) => void },
  ): Promise<StreamableFile> {
    const { stream, filename } = await this.reports.exportVedomost(
      locationId,
      dto,
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return new StreamableFile(stream, { type: XlsxUtils.mimeType });
  }

  @ApiOperation({ summary: 'Search the inventory movements of a product' })
  @ApiOkResponse({ type: ApiResponse(InventoryMovementSearchResponseDto) })
  @Permissions(Read(Claim.INVENTORY))
  @Get(':productId/movements')
  async searchMovements(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Query() dto: InventoryMovementSearchRequestDto,
  ): Promise<BaseResponseDto<InventoryMovementSearchResponseDto>> {
    const { items, totalItems } = await this.inventory.searchMovements(
      locationId,
      productId,
      dto,
    );
    return BaseResponseDto.success(
      new InventoryMovementSearchResponseDto(
        items.map(InventoryMovementResponseDto.fromEntity),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @ApiOperation({ summary: 'Export the inventory movements of a product as XLSX' })
  @ApiProduces(XlsxUtils.mimeType)
  @ApiOkResponse({ description: 'File stream' })
  @Permissions(Read(Claim.INVENTORY_EXPORT))
  @Get(':productId/movements/export')
  async exportMovements(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Query() dto: InventoryMovementExportRequestDto,
    @Res({ passthrough: true })
    res: { setHeader: (name: string, value: string) => void },
  ): Promise<StreamableFile> {
    const { stream, filename } = await this.exports.streamMovements(
      locationId,
      productId,
      dto,
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return new StreamableFile(stream, { type: XlsxUtils.mimeType });
  }

  @ApiOperation({
    summary: 'Create an inventory document',
    description:
      'The document is created open. Use quantity and unitCost for base units. Receipt lines may instead use packagingId, packageQuantity (whole packages), and packageUnitCost. A product may have multiple lines. Responses always expose quantity and unitCost in base units, plus the saved packaging input. An adjustment line may carry countedQuantity instead of quantity: the difference is taken from the stock when the document is posted. With post: true the document is posted in the same request; on an error nothing is saved.',
  })
  @ApiCreatedResponse({ type: ApiResponse(IdResponseDto) })
  @ApiConflictResponse({
    description:
      'Only with post: true. INVENTORY_INSUFFICIENT_STOCK: not enough stock; INVENTORY_ADJUSTMENT_NO_CHANGES: every counted quantity matches the stock',
  })
  @Permissions(Write(Claim.INVENTORY))
  @AcceptsHistoryDate()
  @Post('documents')
  async createDocument(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: CreateInventoryDocumentDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<IdResponseDto>> {
    if (dto.destinationLocationId)
      assertPermission(
        token,
        Write(Claim.INVENTORY),
        dto.destinationLocationId,
      );
    const document = await this.inventory.createDocument(
      locationId,
      dto,
      auditActorFromToken(token, locationId),
    );
    return BaseResponseDto.success({ id: document.id });
  }

  @ApiOperation({ summary: 'Search inventory documents' })
  @ApiOkResponse({ type: ApiResponse(InventoryDocumentSearchResponseDto) })
  @Permissions(Read(Claim.INVENTORY))
  @Get('documents')
  async searchDocuments(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: InventoryDocumentSearchRequestDto,
  ): Promise<BaseResponseDto<InventoryDocumentSearchResponseDto>> {
    const { items, totalItems } = await this.inventory.searchDocuments(
      locationId,
      dto,
    );
    return BaseResponseDto.success(
      new InventoryDocumentSearchResponseDto(
        items.map(InventoryDocumentResponseDto.fromEntity),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @ApiOperation({ summary: 'Get inventory document counts per status' })
  @ApiOkResponse({
    type: ApiResponseArray(InventoryDocumentStatusCountResponseDto),
  })
  @Permissions(Read(Claim.INVENTORY))
  @Get('documents/status-counts')
  async getDocumentStatusCounts(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: InventoryDocumentStatusCountsRequestDto,
  ): Promise<BaseResponseDto<InventoryDocumentStatusCountResponseDto[]>> {
    const counts = await this.inventory.getDocumentStatusCounts(
      locationId,
      dto,
    );
    return BaseResponseDto.success(
      counts.map((row) =>
        Object.assign(new InventoryDocumentStatusCountResponseDto(), row),
      ),
    );
  }

  @ApiOperation({ summary: 'Get an inventory document' })
  @ApiOkResponse({ type: ApiResponse(InventoryDocumentResponseDto) })
  @ApiNotFoundResponse({ description: 'Inventory document not found' })
  @Permissions(Read(Claim.INVENTORY))
  @Get('documents/:documentId')
  async findDocument(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
  ): Promise<BaseResponseDto<InventoryDocumentResponseDto>> {
    return BaseResponseDto.success(
      InventoryDocumentResponseDto.fromEntity(
        await this.inventory.findDocument(locationId, documentId),
      ),
    );
  }

  @ApiOperation({
    summary: 'Replace an inventory document',
    description: 'Only an open document can be replaced. With post: true the document is also posted in the same request; on an error nothing is changed.',
  })
  @ApiOkResponse({ type: ApiResponse(IdResponseDto) })
  @ApiConflictResponse({
    description:
      'Inventory document is immutable. With post: true also INVENTORY_INSUFFICIENT_STOCK and INVENTORY_ADJUSTMENT_NO_CHANGES',
  })
  @Permissions(Write(Claim.INVENTORY))
  @Put('documents/:documentId')
  async updateDocument(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Body() dto: UpdateInventoryDocumentDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<IdResponseDto>> {
    const current = await this.inventory.findDocument(locationId, documentId);
    if (current.destinationLocationId)
      assertPermission(
        token,
        Write(Claim.INVENTORY),
        current.destinationLocationId,
      );
    if (dto.destinationLocationId)
      assertPermission(
        token,
        Write(Claim.INVENTORY),
        dto.destinationLocationId,
      );
    const document = await this.inventory.updateDocument(
      current,
      dto,
      auditActorFromToken(token, locationId),
    );
    return BaseResponseDto.success({ id: document.id });
  }

  @ApiOperation({ summary: 'Post or void an inventory document' })
  @ApiOkResponse({ type: ApiResponse(IdResponseDto) })
  @ApiConflictResponse({
    description:
      'Inventory status transition rejected. INVENTORY_VOID_STOCK_BELOW_ZERO: voiding would make stock negative; responseValue { lines: [{ productId, productName, unit, missingQuantity }] }. INVENTORY_REVERSAL_NOT_ALLOWED: later stock movements',
  })
  @Permissions(Write(Claim.INVENTORY))
  @Patch('documents/:documentId/status')
  async changeDocumentStatus(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Body() dto: UpdateInventoryDocumentStatusDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<IdResponseDto>> {
    const current = await this.inventory.findDocument(locationId, documentId);
    if (current.destinationLocationId)
      assertPermission(
        token,
        Write(Claim.INVENTORY),
        current.destinationLocationId,
      );
    const document = await this.inventory.changeDocumentStatus(
      current,
      dto.status,
      auditActorFromToken(token, locationId),
    );
    return BaseResponseDto.success({ id: document.id });
  }
}
