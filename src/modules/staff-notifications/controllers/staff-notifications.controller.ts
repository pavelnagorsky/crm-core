import {
  Body,
  Controller,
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
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { PermissionScope } from '../../access/enums/permission-scope.enum.js';
import { hasPermission } from '../../access/utils/assert-permission.js';
import { Read } from '../../access/utils/permission.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { StaffNotificationListRequestDto } from '../dto/staff-notification-list-request.dto.js';
import { StaffNotificationListDto } from '../dto/staff-notification-list.dto.js';
import { StaffNotificationReadAllDto } from '../dto/staff-notification-read-all.dto.js';
import { StaffNotificationSettingsDto } from '../dto/staff-notification-settings.dto.js';
import { StaffNotificationUnreadDto } from '../dto/staff-notification-unread.dto.js';
import { UpdateStaffNotificationSettingsDto } from '../dto/update-staff-notification-settings.dto.js';
import { StaffNotificationFeedService } from '../services/staff-notification-feed.service.js';
import { StaffNotificationSettingsService } from '../services/staff-notification-settings.service.js';

const BOOKING_READ = [Read(Claim.BOOKING), Read(Claim.BOOKING_OWN)];

/** The bell of the cabinet and the «Мои» tab of the «Уведомления» section. */
@ApiTags('Staff notifications')
@Controller()
export class StaffNotificationsController {
  constructor(
    private readonly feed: StaffNotificationFeedService,
    private readonly settings: StaffNotificationSettingsService,
  ) {}

  @ApiOperation({
    summary: 'Notifications of the current user in the location, newest first',
  })
  @ApiOkResponse({ type: ApiResponse(StaffNotificationListDto) })
  @ApiBadRequestResponse({ description: 'Invalid cursor' })
  @Permissions(BOOKING_READ)
  @Get('locations/:locationId/staff-notifications')
  async list(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: StaffNotificationListRequestDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<StaffNotificationListDto>> {
    return BaseResponseDto.success(
      StaffNotificationListDto.fromPage(
        await this.feed.page(token.sub, locationId, dto.cursor, dto.limit),
      ),
    );
  }

  @ApiOperation({
    summary:
      'Unread notifications per location where the user sees bookings: `count` of the location, `total` with the rows of its brand; locations without unread are absent',
  })
  @ApiOkResponse({ type: ApiResponse(StaffNotificationUnreadDto) })
  @Auth()
  @Get('staff-notifications/unread')
  async unread(
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<StaffNotificationUnreadDto>> {
    const prefix = `${PermissionScope.LOCATION}:`;
    const locationIds = Object.keys(token.permissions ?? {})
      .filter((scope) => scope.startsWith(prefix))
      .map((scope) => scope.slice(prefix.length))
      .filter((locationId) =>
        BOOKING_READ.some((permission) =>
          hasPermission(token, permission, locationId, true),
        ),
      );
    return BaseResponseDto.success(
      StaffNotificationUnreadDto.fromItems(
        await this.feed.unread(token.sub, locationIds),
      ),
    );
  }

  @ApiOperation({ summary: 'Mark a notification read; repeating is fine' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({
    description:
      'STAFF_NOTIFICATION_NOT_FOUND: no such notification of the user in the location',
  })
  @Permissions(BOOKING_READ)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('locations/:locationId/staff-notifications/:id/read')
  async read(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<void> {
    await this.feed.markRead(token.sub, locationId, id);
  }

  @ApiOperation({
    summary:
      'Mark read every notification of the user in the location delivered up to `before`',
  })
  @ApiNoContentResponse()
  @Permissions(BOOKING_READ)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('locations/:locationId/staff-notifications/read-all')
  async readAll(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: StaffNotificationReadAllDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<void> {
    await this.feed.markAllRead(token.sub, locationId, new Date(dto.before));
  }

  @ApiOperation({ summary: 'Own notification settings in the location' })
  @ApiOkResponse({ type: ApiResponse(StaffNotificationSettingsDto) })
  @Permissions(BOOKING_READ)
  @Get('locations/:locationId/staff-notification-settings')
  async getSettings(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<StaffNotificationSettingsDto>> {
    return BaseResponseDto.success(
      StaffNotificationSettingsDto.fromView(
        await this.settings.view(token.sub, locationId),
      ),
    );
  }

  @ApiOperation({ summary: 'Save own notification settings in the location' })
  @ApiOkResponse({ type: ApiResponse(StaffNotificationSettingsDto) })
  @ApiBadRequestResponse({
    description:
      'STAFF_NOTIFICATION_SCOPE_FORBIDDEN: scope ALL without booking read; VALIDATION_ERROR: a topic repeats',
  })
  @Permissions(BOOKING_READ)
  @Put('locations/:locationId/staff-notification-settings')
  async saveSettings(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: UpdateStaffNotificationSettingsDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<StaffNotificationSettingsDto>> {
    return BaseResponseDto.success(
      StaffNotificationSettingsDto.fromView(
        await this.settings.save(token.sub, locationId, dto.scope, dto.topics),
      ),
    );
  }
}
