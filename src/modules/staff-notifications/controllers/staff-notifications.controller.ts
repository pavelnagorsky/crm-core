import {
  Body,
  Controller,
  ForbiddenException,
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
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { PermissionScope } from '../../access/enums/permission-scope.enum.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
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
import { StaffNotificationTextService } from '../services/staff-notification-text.service.js';

/** The bell of the cabinet and the «Мои» tab of the «Уведомления» section. */
@ApiTags('Staff notifications')
@Controller()
export class StaffNotificationsController {
  constructor(
    private readonly feed: StaffNotificationFeedService,
    private readonly settings: StaffNotificationSettingsService,
    private readonly texts: StaffNotificationTextService,
  ) {}

  @ApiOperation({
    summary: 'List own notifications in a location',
    description: 'Newest first.',
  })
  @ApiOkResponse({ type: ApiResponse(StaffNotificationListDto) })
  @ApiBadRequestResponse({ description: 'Invalid cursor' })
  @Auth()
  @ApiForbiddenResponse({ description: 'No access in the location' })
  @Get('locations/:locationId/staff-notifications')
  async list(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: StaffNotificationListRequestDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<StaffNotificationListDto>> {
    assertLocationAccess(token, locationId);
    const page = await this.feed.page(
      token.sub,
      locationId,
      dto.cursor,
      dto.limit,
    );
    return BaseResponseDto.success(
      StaffNotificationListDto.fromPage(
        page,
        await this.texts.ofFeed(locationId, page.items),
      ),
    );
  }

  @ApiOperation({
    summary: 'Get unread notification counts',
    description:
      'Per location where the user has any access: `count` of the location, `total` with the rows of its brand. Locations without unread are absent.',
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
      .filter((locationId) => hasLocationAccess(token, locationId));
    return BaseResponseDto.success(
      StaffNotificationUnreadDto.fromItems(
        await this.feed.unread(token.sub, locationIds),
      ),
    );
  }

  @ApiOperation({
    summary: 'Mark a notification as read',
    description: 'Safe to repeat.',
  })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({
    description:
      'STAFF_NOTIFICATION_NOT_FOUND: no such notification of the user in the location',
  })
  @Auth()
  @ApiForbiddenResponse({ description: 'No access in the location' })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('locations/:locationId/staff-notifications/:id/read')
  async read(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<void> {
    assertLocationAccess(token, locationId);
    await this.feed.markRead(token.sub, locationId, id);
  }

  @ApiOperation({
    summary: 'Mark all notifications as read',
    description:
      'Notifications of the user in the location delivered up to `before`.',
  })
  @ApiNoContentResponse()
  @Auth()
  @ApiForbiddenResponse({ description: 'No access in the location' })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('locations/:locationId/staff-notifications/read-all')
  async readAll(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: StaffNotificationReadAllDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<void> {
    assertLocationAccess(token, locationId);
    await this.feed.markAllRead(token.sub, locationId, new Date(dto.before));
  }

  @ApiOperation({ summary: 'Get own notification settings in a location' })
  @ApiOkResponse({ type: ApiResponse(StaffNotificationSettingsDto) })
  @Auth()
  @ApiForbiddenResponse({ description: 'No access in the location' })
  @Get('locations/:locationId/staff-notification-settings')
  async getSettings(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<StaffNotificationSettingsDto>> {
    assertLocationAccess(token, locationId);
    return BaseResponseDto.success(
      StaffNotificationSettingsDto.fromView(
        await this.settings.view(token.sub, locationId),
      ),
    );
  }

  @ApiOperation({ summary: 'Save own notification settings in a location' })
  @ApiOkResponse({ type: ApiResponse(StaffNotificationSettingsDto) })
  @ApiBadRequestResponse({
    description:
      'STAFF_NOTIFICATION_SCOPE_FORBIDDEN: scope ALL without booking read; VALIDATION_ERROR: a topic repeats',
  })
  @Auth()
  @ApiForbiddenResponse({ description: 'No access in the location' })
  @Put('locations/:locationId/staff-notification-settings')
  async saveSettings(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: UpdateStaffNotificationSettingsDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<StaffNotificationSettingsDto>> {
    assertLocationAccess(token, locationId);
    return BaseResponseDto.success(
      StaffNotificationSettingsDto.fromView(
        await this.settings.save(token.sub, locationId, dto),
      ),
    );
  }
}

/** Staff notifications are for anyone with some access in the location: «Мои» offers what it gives. */
function hasLocationAccess(
  token: TokenPayloadDto,
  locationId: string,
): boolean {
  const grants =
    token.permissions?.[`${PermissionScope.LOCATION}:${locationId}`];
  return !!grants && !Array.isArray(grants) && Object.keys(grants).length > 0;
}

function assertLocationAccess(
  token: TokenPayloadDto,
  locationId: string,
): void {
  if (!hasLocationAccess(token, locationId)) throw new ForbiddenException();
}
