import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../../shared/dto/base-response.dto.js';
import { Claim } from '../../../access/enums/claim.enum.js';
import { Read } from '../../../access/utils/permission.js';
import { Permissions } from '../../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../../auth/dto/token-payload.dto.js';
import { ClientBookingHistoryItemDto } from '../dto/client-booking-history-item.dto.js';
import { ClientBookingHistoryRequestDto } from '../dto/client-booking-history-request.dto.js';
import { ClientBookingHistoryResponseDto } from '../dto/client-booking-history-response.dto.js';
import { ClientHistoryRequestDto } from '../dto/client-history-request.dto.js';
import { ClientHistorySummaryResponseDto } from '../dto/client-history-summary-response.dto.js';
import { ClientHistoryTotalDto } from '../dto/client-history-total.dto.js';
import { ClientPaymentHistoryItemDto } from '../dto/client-payment-history-item.dto.js';
import { ClientPaymentHistoryResponseDto } from '../dto/client-payment-history-response.dto.js';
import { ClientProductHistoryItemDto } from '../dto/client-product-history-item.dto.js';
import { ClientProductHistoryResponseDto } from '../dto/client-product-history-response.dto.js';
import { ClientSaleHistoryItemDto } from '../dto/client-sale-history-item.dto.js';
import { ClientSaleHistoryResponseDto } from '../dto/client-sale-history-response.dto.js';
import { ClientHistoryService } from '../services/client-history.service.js';

@ApiTags('Client card')
@Controller('brands/:brandId/clients/:clientId/history')
export class ClientHistoryController {
  constructor(private readonly history: ClientHistoryService) {}

  @ApiOperation({
    summary: 'List the bookings of a client',
    description:
      'In all active locations of the brand. Totals count completed bookings only. The amount of a booking is its services plus the products sold in it',
  })
  @ApiOkResponse({ type: ApiResponse(ClientBookingHistoryResponseDto) })
  @ApiBadRequestResponse({ description: 'Invalid filter' })
  @ApiNotFoundResponse({ description: 'Client not found' })
  @Permissions(Read(Claim.CLIENT))
  @Get('bookings')
  async bookings(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('clientId', ParseUUIDPipe) clientId: string,
    @Query() dto: ClientBookingHistoryRequestDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<ClientBookingHistoryResponseDto>> {
    const result = await this.history.bookings(token, brandId, clientId, dto);
    return BaseResponseDto.success(
      new ClientBookingHistoryResponseDto(
        result.items.map(ClientBookingHistoryItemDto.fromEntry),
        result.totals.map(ClientHistoryTotalDto.fromTotal),
        dto.page,
        dto.pageSize,
        result.totalItems,
      ),
    );
  }

  @ApiOperation({
    summary: 'List the sales of a client',
    description:
      'Orders that are not a completed visit. A voided sale is listed with amount 0.00 and is left out of the totals',
  })
  @ApiOkResponse({ type: ApiResponse(ClientSaleHistoryResponseDto) })
  @ApiBadRequestResponse({ description: 'Invalid filter' })
  @ApiNotFoundResponse({ description: 'Client not found' })
  @Permissions(Read(Claim.CLIENT))
  @Get('sales')
  async sales(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('clientId', ParseUUIDPipe) clientId: string,
    @Query() dto: ClientHistoryRequestDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<ClientSaleHistoryResponseDto>> {
    const result = await this.history.sales(token, brandId, clientId, dto);
    return BaseResponseDto.success(
      new ClientSaleHistoryResponseDto(
        result.items.map(ClientSaleHistoryItemDto.fromEntry),
        result.totals.map(ClientHistoryTotalDto.fromTotal),
        dto.page,
        dto.pageSize,
        result.totalItems,
      ),
    );
  }

  @ApiOperation({
    summary: 'List the products sold to a client',
    description: 'By order line.',
  })
  @ApiOkResponse({ type: ApiResponse(ClientProductHistoryResponseDto) })
  @ApiBadRequestResponse({ description: 'Invalid filter' })
  @ApiNotFoundResponse({ description: 'Client not found' })
  @Permissions(Read(Claim.CLIENT))
  @Get('products')
  async products(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('clientId', ParseUUIDPipe) clientId: string,
    @Query() dto: ClientHistoryRequestDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<ClientProductHistoryResponseDto>> {
    const result = await this.history.products(token, brandId, clientId, dto);
    return BaseResponseDto.success(
      new ClientProductHistoryResponseDto(
        result.items.map(ClientProductHistoryItemDto.fromEntry),
        result.totals.map(ClientHistoryTotalDto.fromTotal),
        dto.page,
        dto.pageSize,
        result.totalItems,
      ),
    );
  }

  @ApiOperation({
    summary: 'List the payments and refunds of a client',
    description: 'Voided records are hidden. Totals are payments minus refunds',
  })
  @ApiOkResponse({ type: ApiResponse(ClientPaymentHistoryResponseDto) })
  @ApiBadRequestResponse({ description: 'Invalid filter' })
  @ApiNotFoundResponse({ description: 'Client not found' })
  @Permissions(Read(Claim.CLIENT))
  @Get('payments')
  async payments(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('clientId', ParseUUIDPipe) clientId: string,
    @Query() dto: ClientHistoryRequestDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<ClientPaymentHistoryResponseDto>> {
    const result = await this.history.payments(token, brandId, clientId, dto);
    return BaseResponseDto.success(
      new ClientPaymentHistoryResponseDto(
        result.items.map(ClientPaymentHistoryItemDto.fromEntry),
        result.totals.map(ClientHistoryTotalDto.fromTotal),
        dto.page,
        dto.pageSize,
        result.totalItems,
      ),
    );
  }

  @ApiOperation({
    summary: 'Get the history summary of a client',
    description:
      'Row counts of the four history lists without filters and the locations that have any.',
  })
  @ApiOkResponse({ type: ApiResponse(ClientHistorySummaryResponseDto) })
  @ApiNotFoundResponse({ description: 'Client not found' })
  @Permissions(Read(Claim.CLIENT))
  @Get('summary')
  async summary(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('clientId', ParseUUIDPipe) clientId: string,
  ): Promise<BaseResponseDto<ClientHistorySummaryResponseDto>> {
    return BaseResponseDto.success(
      ClientHistorySummaryResponseDto.fromCounts(
        await this.history.counts(brandId, clientId),
      ),
    );
  }
}
