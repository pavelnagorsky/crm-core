import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  StreamableFile,
  UploadedFile,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { XlsxFile } from '../../../shared/xlsx/interfaces/xlsx-file.interface.js';
import { XlsxUtils } from '../../../shared/xlsx/xlsx.utils.js';
import { Claim } from '../../access/enums/claim.enum.js';
import {
  assertPermission,
  hasPermission,
} from '../../access/utils/assert-permission.js';
import { Write } from '../../access/utils/permission.js';
import { auditActorFromToken } from '../../audit/utils/audit-actor-from-token.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { LocationService } from '../../location/services/location.service.js';
import { ProductImportFile } from '../decorators/product-import-file.decorator.js';
import { ProductImportPreviewDto } from '../dto/product-import-preview.dto.js';
import { ProductImportRequestDto } from '../dto/product-import-request.dto.js';
import { ProductImportResultDto } from '../dto/product-import-result.dto.js';
import { ProductImportScope } from '../interfaces/product-import-scope.interface.js';
import { ProductImportUpload } from '../interfaces/product-import-upload.interface.js';
import { ProductImportSheetService } from '../services/product-import-sheet.service.js';
import { ProductImportService } from '../services/product-import.service.js';

const FILE = { type: 'string', format: 'binary' };
const FILE_BODY = {
  schema: { type: 'object', required: ['file'], properties: { file: FILE } },
};

/** Products from an Excel file. Every route also needs Write(PRODUCT_CATALOG) of the brand. */
@ApiTags('Products')
@Controller('locations/:locationId/product-import')
export class ProductImportController {
  constructor(
    private readonly importer: ProductImportService,
    private readonly sheets: ProductImportSheetService,
    private readonly locations: LocationService,
  ) {}

  @ApiOperation({ summary: 'Download the product import template' })
  @ApiProduces(XlsxUtils.mimeType)
  @ApiOkResponse({ description: 'File stream' })
  @Permissions(Write(Claim.PRODUCT_LOCATION))
  @Get('template')
  async template(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @TokenPayload() token: TokenPayloadDto,
    @Res({ passthrough: true })
    res: { setHeader: (name: string, value: string) => void },
  ): Promise<StreamableFile> {
    await this.scope(locationId, token);
    return this.stream(this.sheets.template(), res);
  }

  @ApiOperation({
    summary: 'Preview a product import',
    description: 'Checks the file: what is added, similar, skipped and wrong.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody(FILE_BODY)
  @ApiOkResponse({ type: ApiResponse(ProductImportPreviewDto) })
  @ApiBadRequestResponse({
    description: 'PRODUCT_IMPORT_FILE_INVALID { reason, columns? }',
  })
  @ApiPayloadTooLargeResponse({ description: 'PRODUCT_IMPORT_FILE_TOO_LARGE' })
  @Permissions(Write(Claim.PRODUCT_LOCATION))
  @ProductImportFile()
  @HttpCode(HttpStatus.OK)
  @Post('preview')
  async preview(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @UploadedFile() file: ProductImportUpload | undefined,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<ProductImportPreviewDto>> {
    const { plan, planHash } = await this.importer.preview(
      await this.scope(locationId, token),
      file,
    );
    return BaseResponseDto.success(
      ProductImportPreviewDto.fromPlan(plan, planHash),
    );
  }

  @ApiOperation({
    summary: 'Download the errors of a product import',
    description: 'The rows of the file that have errors.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody(FILE_BODY)
  @ApiProduces(XlsxUtils.mimeType)
  @ApiOkResponse({ description: 'File stream' })
  @Permissions(Write(Claim.PRODUCT_LOCATION))
  @ProductImportFile()
  @HttpCode(HttpStatus.OK)
  @Post('errors')
  async errors(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @UploadedFile() file: ProductImportUpload | undefined,
    @TokenPayload() token: TokenPayloadDto,
    @Res({ passthrough: true })
    res: { setHeader: (name: string, value: string) => void },
  ): Promise<StreamableFile> {
    return this.stream(
      await this.importer.errorsFile(await this.scope(locationId, token), file),
      res,
    );
  }

  @ApiOperation({
    summary: 'Import products',
    description: 'Products, categories, location settings and stock.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file', 'planHash'],
      properties: {
        file: FILE,
        planHash: { type: 'string' },
        createRows: {
          type: 'string',
          example: '31,77',
          description: 'Similar rows to create, separated by commas',
        },
      },
    },
  })
  @ApiOkResponse({ type: ApiResponse(ProductImportResultDto) })
  @ApiBadRequestResponse({
    description:
      'PRODUCT_IMPORT_FILE_INVALID { reason, columns? }, PRODUCT_IMPORT_NOTHING',
  })
  @ApiConflictResponse({
    description: 'PRODUCT_IMPORT_CHANGED: preview the file again',
  })
  @ApiPayloadTooLargeResponse({ description: 'PRODUCT_IMPORT_FILE_TOO_LARGE' })
  @Permissions(Write(Claim.PRODUCT_LOCATION))
  @ProductImportFile()
  @HttpCode(HttpStatus.OK)
  @Post()
  async import(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @UploadedFile() file: ProductImportUpload | undefined,
    @Body() dto: ProductImportRequestDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<ProductImportResultDto>> {
    const result = await this.importer.import(
      await this.scope(locationId, token),
      file,
      dto.planHash,
      ProductImportRequestDto.rows(dto),
      auditActorFromToken(token, locationId),
    );
    return BaseResponseDto.success(ProductImportResultDto.fromResult(result));
  }

  /** The route has no brand id, so the guard cannot check the brand permission. */
  private async scope(
    locationId: string,
    token: TokenPayloadDto,
  ): Promise<ProductImportScope> {
    const { brandId } = await this.locations.findById(locationId);
    assertPermission(token, Write(Claim.PRODUCT_CATALOG), brandId);
    return {
      brandId,
      locationId,
      canReceive: hasPermission(token, Write(Claim.INVENTORY), locationId),
    };
  }

  private stream(
    file: XlsxFile,
    res: { setHeader: (name: string, value: string) => void },
  ): StreamableFile {
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${file.filename}"`,
    );
    return new StreamableFile(file.stream as never, {
      type: XlsxUtils.mimeType,
    });
  }
}
