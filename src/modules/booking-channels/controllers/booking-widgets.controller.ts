import { auditActorFromToken } from '../../audit/utils/audit-actor-from-token.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiForbiddenResponse,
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
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { BookingWidgetResponseDto } from '../dto/booking-widget-response.dto.js';
import { BookingWidgetListItemResponseDto } from '../dto/booking-widget-list-item-response.dto.js';
import { SaveBookingWidgetDto } from '../dto/save-booking-widget.dto.js';
import { UpdateBookingChannelStatusDto } from '../dto/update-booking-channel-status.dto.js';
import { BookingWidgetWithLocations } from '../interfaces/booking-widget-with-locations.interface.js';
import { ChannelResponseContextService } from '../services/channel-response-context.service.js';
import { BookingWidgetsService } from '../services/booking-widgets.service.js';

@ApiTags('Booking widgets')
@Controller('locations/:locationId/booking-widgets')
export class BookingWidgetsController {
  constructor(
    private readonly widgets: BookingWidgetsService,
    private readonly context: ChannelResponseContextService,
  ) {}

  @ApiOperation({
    summary: 'List booking widgets',
    description: 'Widgets of this location and widgets with it among their locations.',
  })
  @ApiOkResponse({ type: ApiResponseArray(BookingWidgetListItemResponseDto) })
  @Permissions(Read(Claim.BOOKING_CHANNEL))
  @Get()
  async list(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BookingWidgetListItemResponseDto[]>> {
    const widgets = await this.widgets.list(locationId);
    const contexts = await this.context.forWidgets(widgets, token);
    return BaseResponseDto.success(
      widgets.map((item) =>
        BookingWidgetListItemResponseDto.fromListEntity(item, contexts.get(item.id)!),
      ),
    );
  }

  @ApiOperation({
    summary: 'Create a booking widget',
    description: 'Created with its settings and status.',
  })
  @ApiCreatedResponse({ type: ApiResponse(BookingWidgetResponseDto) })
  @ApiConflictResponse({
    description: 'Widget title already exists in its location',
  })
  @ApiBadRequestResponse({ description: 'BOOKING_CHANNEL_LOCATIONS_INVALID' })
  @ApiForbiddenResponse({ description: 'No Write(BOOKING_CHANNEL) at one of the widget locations' })
  @Permissions(Write(Claim.BOOKING_CHANNEL))
  @Post()
  async create(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: SaveBookingWidgetDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BookingWidgetResponseDto>> {
    const widget = await this.widgets.create(
      locationId,
      dto,
      token,
      auditActorFromToken(token, locationId),
    );
    return this.toResponse(widget, token);
  }

  @ApiOperation({
    summary: 'Get a booking widget',
    description: 'With its initialization history: the last 10 site pages it loaded on.',
  })
  @ApiOkResponse({ type: ApiResponse(BookingWidgetListItemResponseDto) })
  @ApiNotFoundResponse({ description: 'Booking widget not found' })
  @Permissions(Read(Claim.BOOKING_CHANNEL))
  @Get(':widgetId')
  async findById(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('widgetId', ParseUUIDPipe) widgetId: string,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BookingWidgetListItemResponseDto>> {
    const widget = await this.widgets.findInLocationWithHistory(
      locationId,
      widgetId,
    );
    const contexts = await this.context.forWidgets([widget], token);
    return BaseResponseDto.success(
      BookingWidgetListItemResponseDto.fromListEntity(widget, contexts.get(widget.id)!),
    );
  }

  @ApiOperation({
    summary: 'Update a booking widget',
    description: 'Settings and status are saved atomically.',
  })
  @ApiOkResponse({ type: ApiResponse(BookingWidgetResponseDto) })
  @ApiNotFoundResponse({ description: 'Booking widget not found' })
  @ApiConflictResponse({
    description: 'Widget title already exists in this business',
  })
  @Permissions(Write(Claim.BOOKING_CHANNEL))
  @Put(':widgetId')
  async update(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('widgetId', ParseUUIDPipe) widgetId: string,
    @Body() dto: SaveBookingWidgetDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BookingWidgetResponseDto>> {
    const widget = await this.widgets.update(
      locationId,
      widgetId,
      dto,
      token,
      auditActorFromToken(token, locationId),
    );
    return this.toResponse(widget, token);
  }

  @ApiOperation({ summary: 'Publish or unpublish a booking widget' })
  @ApiOkResponse({ type: ApiResponse(BookingWidgetResponseDto) })
  @ApiNotFoundResponse({ description: 'Booking widget not found' })
  @ApiConflictResponse({
    description:
      'Status is already set, booking is closed, or nothing is bookable',
  })
  @Permissions(Write(Claim.BOOKING_CHANNEL))
  @Patch(':widgetId/status')
  async updateStatus(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('widgetId', ParseUUIDPipe) widgetId: string,
    @Body() dto: UpdateBookingChannelStatusDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BookingWidgetResponseDto>> {
    const widget = await this.widgets.changeStatus(
      locationId,
      widgetId,
      dto.status,
      token,
      auditActorFromToken(token, locationId),
    );
    return this.toResponse(widget, token);
  }

  @ApiOperation({ summary: 'Delete a booking widget' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'Booking widget not found' })
  @Permissions(Write(Claim.BOOKING_CHANNEL))
  @Delete(':widgetId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('widgetId', ParseUUIDPipe) widgetId: string,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<void> {
    await this.widgets.delete(
      locationId,
      widgetId,
      token,
      auditActorFromToken(token, locationId),
    );
  }

  private async toResponse(
    widget: BookingWidgetWithLocations,
    token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BookingWidgetResponseDto>> {
    const contexts = await this.context.forWidgets([widget], token);
    return BaseResponseDto.success(
      BookingWidgetResponseDto.fromEntity(widget, contexts.get(widget.id)!),
    );
  }
}
