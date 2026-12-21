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
  Query,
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
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { ApiResponseArray } from '../../../shared/dto/api-response-array.dto.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read, Write } from '../../access/utils/permission.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { BookingPageResponseDto } from '../dto/booking-page-response.dto.js';
import { SaveBookingPageDto } from '../dto/save-booking-page.dto.js';
import { SlugAvailabilityQueryDto } from '../dto/slug-availability-query.dto.js';
import { SlugAvailabilityResponseDto } from '../dto/slug-availability-response.dto.js';
import { UpdateBookingChannelStatusDto } from '../dto/update-booking-channel-status.dto.js';
import { BookingNetworkPageSummaryDto } from '../dto/booking-network-page-summary.dto.js';
import { BookingPageWithLocations } from '../interfaces/booking-page-with-locations.interface.js';
import { ChannelResponseContextService } from '../services/channel-response-context.service.js';
import { BookingPagesService } from '../services/booking-pages.service.js';

@ApiTags('Booking pages')
@Controller('locations/:locationId/booking-pages')
export class BookingPagesController {
  constructor(
    private readonly pages: BookingPagesService,
    private readonly context: ChannelResponseContextService,
  ) {}

  @ApiOperation({ summary: 'Check the availability of a booking page slug' })
  @ApiOkResponse({ type: ApiResponse(SlugAvailabilityResponseDto) })
  @Permissions(Read(Claim.BOOKING_CHANNEL))
  @Get('slug-availability')
  async checkSlug(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() query: SlugAvailabilityQueryDto,
  ): Promise<BaseResponseDto<SlugAvailabilityResponseDto>> {
    const result = await this.pages.checkSlug(query.slug, query.pageId);
    return BaseResponseDto.success(SlugAvailabilityResponseDto.from(result));
  }

  @ApiOperation({
    summary: 'Get the network booking page',
    description: 'The network page of the brand of this location. Null when the brand has none. The cabinet offers to create one only then.',
  })
  @ApiOkResponse({ type: ApiResponse(BookingNetworkPageSummaryDto) })
  @Permissions(Read(Claim.BOOKING_CHANNEL))
  @Get('network')
  async findNetwork(
    @Param('locationId', ParseUUIDPipe) locationId: string,
  ): Promise<BaseResponseDto<BookingNetworkPageSummaryDto | null>> {
    const summary = await this.pages.findNetwork(locationId);
    return BaseResponseDto.success(
      summary ? BookingNetworkPageSummaryDto.from(summary) : null,
    );
  }

  @ApiOperation({
    summary: 'List booking pages',
    description: 'The page of this location and the network page it is in.',
  })
  @ApiOkResponse({ type: ApiResponseArray(BookingPageResponseDto) })
  @Permissions(Read(Claim.BOOKING_CHANNEL))
  @Get()
  async list(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BookingPageResponseDto[]>> {
    const pages = await this.pages.list(locationId);
    const contexts = await this.context.forPages(pages, token);
    return BaseResponseDto.success(
      pages.map((item) =>
        BookingPageResponseDto.fromEntity(item, contexts.get(item.id)!),
      ),
    );
  }

  @ApiOperation({
    summary:
      'Create a booking page',
    description:
      'The page of this location or the network page of the brand. It starts as a draft. NETWORK needs locationIds and Write(BOOKING_CHANNEL) at each of them (403 otherwise).',
  })
  @ApiCreatedResponse({ type: ApiResponse(BookingPageResponseDto) })
  @ApiBadRequestResponse({ description: 'BOOKING_CHANNEL_LOCATIONS_INVALID' })
  @ApiConflictResponse({
    description:
      'BOOKING_PAGE_ALREADY_EXISTS (the location has its own page), BOOKING_NETWORK_PAGE_EXISTS (the brand has a network page) or the slug is already used',
  })
  @ApiUnprocessableEntityResponse({
    description: 'Cover is not an image from this business',
  })
  @Permissions(Write(Claim.BOOKING_CHANNEL))
  @Post()
  async create(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: SaveBookingPageDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BookingPageResponseDto>> {
    const page = await this.pages.create(
      locationId,
      dto,
      token,
      auditActorFromToken(token, locationId),
    );
    return this.toResponse(page, token);
  }

  @ApiOperation({ summary: 'Get a booking page' })
  @ApiOkResponse({ type: ApiResponse(BookingPageResponseDto) })
  @ApiNotFoundResponse({ description: 'Booking page not found' })
  @Permissions(Read(Claim.BOOKING_CHANNEL))
  @Get(':pageId')
  async findById(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('pageId', ParseUUIDPipe) pageId: string,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BookingPageResponseDto>> {
    const page = await this.pages.findInLocation(locationId, pageId);
    return this.toResponse(page, token);
  }

  @ApiOperation({
    summary: 'Update a booking page',
    description: 'Replaces the content. The status is unchanged.',
  })
  @ApiOkResponse({ type: ApiResponse(BookingPageResponseDto) })
  @ApiNotFoundResponse({ description: 'Booking page not found' })
  @ApiBadRequestResponse({ description: 'BOOKING_CHANNEL_LOCATIONS_INVALID' })
  @ApiForbiddenResponse({
    description: 'No Write(BOOKING_CHANNEL) at one of the old or new locations of a network page',
  })
  @ApiConflictResponse({ description: 'Slug is already used' })
  @ApiUnprocessableEntityResponse({
    description: 'Cover is not an image from this business',
  })
  @Permissions(Write(Claim.BOOKING_CHANNEL))
  @Put(':pageId')
  async update(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('pageId', ParseUUIDPipe) pageId: string,
    @Body() dto: SaveBookingPageDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BookingPageResponseDto>> {
    const page = await this.pages.update(
      locationId,
      pageId,
      dto,
      token,
      auditActorFromToken(token, locationId),
    );
    return this.toResponse(page, token);
  }

  @ApiOperation({ summary: 'Publish or unpublish a booking page' })
  @ApiOkResponse({ type: ApiResponse(BookingPageResponseDto) })
  @ApiNotFoundResponse({ description: 'Booking page not found' })
  @ApiConflictResponse({
    description:
      'Status is already set, booking is closed, or nothing is bookable',
  })
  @Permissions(Write(Claim.BOOKING_CHANNEL))
  @Patch(':pageId/status')
  async updateStatus(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('pageId', ParseUUIDPipe) pageId: string,
    @Body() dto: UpdateBookingChannelStatusDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BookingPageResponseDto>> {
    const page = await this.pages.changeStatus(
      locationId,
      pageId,
      dto.status,
      token,
      auditActorFromToken(token, locationId),
    );
    return this.toResponse(page, token);
  }

  @ApiOperation({ summary: 'Delete a booking page' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'Booking page not found' })
  @Permissions(Write(Claim.BOOKING_CHANNEL))
  @Delete(':pageId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('pageId', ParseUUIDPipe) pageId: string,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<void> {
    await this.pages.delete(
      locationId,
      pageId,
      token,
      auditActorFromToken(token, locationId),
    );
  }

  private async toResponse(
    page: BookingPageWithLocations,
    token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BookingPageResponseDto>> {
    const contexts = await this.context.forPages([page], token);
    return BaseResponseDto.success(
      BookingPageResponseDto.fromEntity(page, contexts.get(page.id)!),
    );
  }
}
