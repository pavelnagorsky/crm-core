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
  Put,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiProduces,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read, Write } from '../../access/utils/permission.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { IdResponseDto } from '../../../shared/dto/id-response.dto.js';
import { XlsxUtils } from '../../../shared/xlsx/xlsx.utils.js';
import { auditActorFromToken } from '../../audit/utils/audit-actor-from-token.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { ClientReadAccess } from '../decorators/client-read-access.decorator.js';
import { ClientExportRequestDto } from '../export/dto/client-export-request.dto.js';
import { ClientsExportService } from '../export/services/clients-export.service.js';
import { ClientLookupRequestDto } from '../dto/client-lookup-request.dto.js';
import { ClientResponseDto } from '../dto/client-response.dto.js';
import { ClientSearchRequestDto } from '../dto/client-search-request.dto.js';
import { ClientSearchResponseDto } from '../dto/client-search-response.dto.js';
import { ClientListItemDto } from '../dto/client-list-item.dto.js';
import { ClientListResponseDto } from '../dto/client-list-response.dto.js';
import { ClientSegmentCountsRequestDto } from '../dto/client-segment-counts-request.dto.js';
import { ClientSegmentCountsResponseDto } from '../dto/client-segment-counts-response.dto.js';
import { CreateClientDto } from '../dto/create-client.dto.js';
import { SetClientBanDto } from '../dto/set-client-ban.dto.js';
import { SetClientMailingsOptOutDto } from '../dto/set-client-mailings-opt-out.dto.js';
import { UpdateClientDto } from '../dto/update-client.dto.js';
import { ClientImportFile } from '../import/decorators/client-import-upload.decorator.js';
import { ClientImportResponseDto } from '../import/dto/client-import-response.dto.js';
import { ClientsImportService } from '../import/services/clients-import.service.js';
import { ClientsService } from '../services/clients.service.js';
import { ClientReferralViewService } from '../services/client-referral-view.service.js';
import { ClientListService } from '../services/client-list.service.js';
import { ClientListEntry } from '../interfaces/client-list-entry.interface.js';
import { ClientDiscountStatsService } from '../../bookings/aggregates/services/client-discount-stats.service.js';
import { segmentDay } from '../rules/client-segment.rules.js';
import { Client } from '@prisma/client';

@ApiTags('Clients')
@Controller('brands/:brandId/clients')
export class ClientsController {
  constructor(
    private readonly clientsService: ClientsService,
    private readonly clientList: ClientListService,
    private readonly clientsImportService: ClientsImportService,
    private readonly clientsExportService: ClientsExportService,
    private readonly clientDiscountStats: ClientDiscountStatsService,
    private readonly referrals: ClientReferralViewService,
  ) {}

  @ApiOperation({ summary: 'Create a client' })
  @ApiCreatedResponse({ type: ApiResponse(IdResponseDto) })
  @ApiConflictResponse({ description: 'Phone number already in use' })
  @Permissions(Write(Claim.CLIENT))
  @Post()
  async create(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: CreateClientDto,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<BaseResponseDto<IdResponseDto>> {
    const client = await this.clientsService.create(
      brandId,
      dto,
      auditActorFromToken(tokenPayload, brandId),
    );
    return BaseResponseDto.success({ id: client.id });
  }

  @ApiOperation({ summary: 'Import clients from XLSX' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiOkResponse({ type: ApiResponse(ClientImportResponseDto) })
  @ApiBadRequestResponse({
    description:
      'Import file is missing, corrupt, empty, over the row limit, or has no required columns',
  })
  @ApiPayloadTooLargeResponse({
    description: 'Import file exceeds the size limit',
  })
  @ApiUnprocessableEntityResponse({
    description: 'Import file is not an .xlsx spreadsheet',
  })
  @Permissions(Write(Claim.CLIENT_IMPORT))
  @ClientImportFile()
  @Post('import')
  async import(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<BaseResponseDto<ClientImportResponseDto>> {
    const result = await this.clientsImportService.import(
      brandId,
      file,
      auditActorFromToken(tokenPayload, brandId),
    );
    return BaseResponseDto.success(
      new ClientImportResponseDto(result),
    );
  }

  @ApiOperation({ summary: 'Update a client' })
  @ApiOkResponse({ type: ApiResponse(IdResponseDto) })
  @ApiNotFoundResponse({ description: 'Client not found' })
  @ApiConflictResponse({ description: 'Phone number already in use' })
  @Permissions(Write(Claim.CLIENT))
  @Put(':id')
  async update(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateClientDto,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<BaseResponseDto<IdResponseDto>> {
    const updated = await this.clientsService.update(
      brandId,
      id,
      dto,
      auditActorFromToken(tokenPayload, brandId),
    );
    return BaseResponseDto.success({ id: updated.id });
  }

  @ApiOperation({
    summary: 'Ban or unban a client',
    description: 'Applies to online booking.',
  })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'Client not found' })
  @ApiConflictResponse({ description: 'Client ban is already in this state' })
  @Permissions(Write(Claim.CLIENT_BAN))
  @Patch(':id/ban')
  @HttpCode(HttpStatus.NO_CONTENT)
  async setBan(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetClientBanDto,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<void> {
    await this.clientsService.setBan(
      brandId,
      id,
      dto,
      auditActorFromToken(tokenPayload, brandId),
    );
  }

  @ApiOperation({
    summary: 'Set the mailings opt-out of a client',
    description:
      'Opts the client out of the brand mailings or takes them back. docs/mailings-api.md, section 7. The same state again changes nothing. Messages about bookings are not mailings and still go.',
  })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'Client not found' })
  @Permissions(Write(Claim.CLIENT))
  @Patch(':id/mailings-opt-out')
  @HttpCode(HttpStatus.NO_CONTENT)
  async setMailingsOptOut(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetClientMailingsOptOutDto,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<void> {
    await this.clientsService.setMailingsOptOut(
      id,
      dto.optedOut,
      auditActorFromToken(tokenPayload, brandId),
      brandId,
    );
  }

  @ApiOperation({ summary: 'Export clients as XLSX' })
  @ApiProduces(XlsxUtils.mimeType)
  @ApiOkResponse({ description: 'File stream' })
  @Permissions(Read(Claim.CLIENT_EXPORT))
  @Get('export')
  async export(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Query() dto: ClientExportRequestDto,
    @Res({ passthrough: true })
    res: { setHeader: (name: string, value: string) => void },
  ): Promise<StreamableFile> {
    const { stream, filename } = await this.clientsExportService.stream(
      brandId,
      dto,
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return new StreamableFile(stream, { type: XlsxUtils.mimeType });
  }

  @ApiOperation({
    summary:
      'Look up clients for a booking',
    description:
      'Finds clients by phone digits or a search term, one short page. Open to client:read and to anyone who can create a manual booking in a brand location. For the booking dialog. Requires phone or search; pageSize is at most 20 (default 6); no export and no custom order: phone matches that start with the typed digits first, then newest clients first. The full client list stays behind client:read (GET /brands/{brandId}/clients).',
  })
  @ApiOkResponse({ type: ApiResponse(ClientSearchResponseDto) })
  @ApiBadRequestResponse({
    description:
      'Neither phone nor search, phone too short or too long, pageSize above 20, or orderBy sent',
  })
  @ClientReadAccess()
  @Get('lookup')
  async lookup(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Query() dto: ClientLookupRequestDto,
  ): Promise<BaseResponseDto<ClientSearchResponseDto>> {
    const { items, totalItems } = await this.clientList.page(
      brandId,
      { search: dto.search, phone: dto.phone },
      dto.page,
      dto.pageSize,
    );
    return BaseResponseDto.success(
      new ClientSearchResponseDto(
        await this.toResponses(
          brandId,
          items.map((entry) => entry.client),
        ),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @ApiOperation({
    summary: 'Get client counts per segment',
    description:
      'One count per tab of GET /brands/{brandId}/clients with the same filters, segment aside. Tabs and counts use one definition, so a tab count equals totalItems of the list with that segment.',
  })
  @ApiOkResponse({ type: ApiResponse(ClientSegmentCountsResponseDto) })
  @Permissions(Read(Claim.CLIENT))
  @Get('segment-counts')
  async segmentCounts(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Query() dto: ClientSegmentCountsRequestDto,
  ): Promise<BaseResponseDto<ClientSegmentCountsResponseDto>> {
    return BaseResponseDto.success(
      ClientSegmentCountsResponseDto.fromCounts(
        await this.clientList.segmentCounts(brandId, dto),
      ),
    );
  }

  @ApiOperation({
    summary: 'Get a client',
    description:
      'The full card. Open to client:read and to anyone who can create a manual booking in a brand location.',
  })
  @ApiOkResponse({ type: ApiResponse(ClientResponseDto) })
  @ApiNotFoundResponse({ description: 'Client not found' })
  @ClientReadAccess()
  @Get(':id')
  async findById(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<BaseResponseDto<ClientResponseDto>> {
    const client = await this.clientsService.findInBrand(brandId, id);
    const [response] = await this.toResponses(brandId, [client]);
    return BaseResponseDto.success(response);
  }

  @ApiOperation({
    summary: 'Search clients',
    description:
      'Clients of the brand with their visits, money and birthday (activity). The read model behind activity is updated by events right after a change, so a just changed visit may show a moment later.',
  })
  @ApiOkResponse({ type: ApiResponse(ClientListResponseDto) })
  @ApiBadRequestResponse({
    description:
      'phone has fewer than 3 digits besides a trunk prefix, or more than 20 digits',
  })
  @Permissions(Read(Claim.CLIENT))
  @Get()
  async search(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Query() dto: ClientSearchRequestDto,
  ): Promise<BaseResponseDto<ClientListResponseDto>> {
    const { items, totalItems } = await this.clientList.page(
      brandId,
      dto,
      dto.page,
      dto.pageSize,
    );
    return BaseResponseDto.success(
      new ClientListResponseDto(
        await this.toListItems(items, segmentDay(dto.today)),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  private async toListItems(
    entries: ClientListEntry[],
    today: string,
  ): Promise<ClientListItemDto[]> {
    const stats = await this.clientDiscountStats.clientDiscountStats(
      entries.map((entry) => entry.client.id),
    );
    return entries.map((entry) =>
      ClientListItemDto.fromEntry(entry, today, stats.get(entry.client.id)),
    );
  }

  /** Client cards with the personal discount use and the referrer, grouped queries per page. */
  private async toResponses(
    brandId: string,
    clients: Client[],
  ): Promise<ClientResponseDto[]> {
    const [stats, referrals] = await Promise.all([
      this.clientDiscountStats.clientDiscountStats(
        clients.map((client) => client.id),
      ),
      this.referrals.views(brandId, clients),
    ]);
    return clients.map((client) =>
      ClientResponseDto.fromEntity(
        client,
        stats.get(client.id),
        referrals.get(client.id),
      ),
    );
  }
}
