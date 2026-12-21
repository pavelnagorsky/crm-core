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
  ApiConflictResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Write } from '../../access/utils/permission.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { ClientNotificationsDto } from '../dto/client-notifications.dto.js';
import { SendTestSmsDto } from '../dto/send-test-sms.dto.js';
import { SmsMessageSearchRequestDto } from '../dto/sms-message-search-request.dto.js';
import { SmsMessageSearchResponseDto } from '../dto/sms-message-search-response.dto.js';
import { SmsMessageDto } from '../dto/sms-message.dto.js';
import { UpdateClientNotificationsDto } from '../dto/update-client-notifications.dto.js';
import { ClientNotificationsService } from '../services/client-notifications.service.js';
import { SmsLocationService } from '../services/sms-location.service.js';
import { SmsMessageService } from '../services/sms-message.service.js';
import { SmsTestService } from '../services/sms-test.service.js';

/** The «Уведомления» section of a location: settings, the SMS log and the test SMS. */
@ApiTags('Client notifications')
@Controller('locations/:locationId')
export class ClientNotificationsController {
  constructor(
    private readonly notifications: ClientNotificationsService,
    private readonly messages: SmsMessageService,
    private readonly locations: SmsLocationService,
    private readonly tests: SmsTestService,
  ) {}

  @ApiOperation({ summary: 'Get the client notification settings' })
  @ApiOkResponse({ type: ApiResponse(ClientNotificationsDto) })
  @Permissions(Write(Claim.LOCATION_SETTINGS))
  @Get('client-notifications')
  async get(
    @Param('locationId', ParseUUIDPipe) locationId: string,
  ): Promise<BaseResponseDto<ClientNotificationsDto>> {
    return BaseResponseDto.success(
      ClientNotificationsDto.fromView(
        await this.notifications.view(locationId),
      ),
    );
  }

  @ApiOperation({ summary: 'Save the client notification settings' })
  @ApiOkResponse({ type: ApiResponse(ClientNotificationsDto) })
  @ApiBadRequestResponse({
    description:
      'SMS_TEXT_EMPTY, SMS_TEXT_UNKNOWN_VARIABLE, SMS_TEXT_TOO_LONG with responseValue { field: "sms.<event>" | "reminderText" }; SMS_REMINDER_DUPLICATE',
  })
  @Permissions(Write(Claim.LOCATION_SETTINGS))
  @Put('client-notifications')
  async update(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: UpdateClientNotificationsDto,
  ): Promise<BaseResponseDto<ClientNotificationsDto>> {
    return BaseResponseDto.success(
      ClientNotificationsDto.fromView(
        await this.notifications.update(locationId, dto),
      ),
    );
  }

  @ApiOperation({
    summary: 'List the SMS log of a location',
    description: 'Newest first.',
  })
  @ApiOkResponse({ type: ApiResponse(SmsMessageSearchResponseDto) })
  @Permissions(Write(Claim.LOCATION_SETTINGS))
  @Get('sms-messages')
  async search(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: SmsMessageSearchRequestDto,
  ): Promise<BaseResponseDto<SmsMessageSearchResponseDto>> {
    const { timezone } = await this.locations.profile(locationId);
    const { items, totalItems } = await this.messages.search(
      locationId,
      timezone,
      dto,
    );
    return BaseResponseDto.success(
      new SmsMessageSearchResponseDto(
        items.map(SmsMessageDto.fromEntity),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @ApiOperation({
    summary: 'Send a test SMS',
    description:
      'Sent now, at any hour. The result is in the status of the message.',
  })
  @ApiOkResponse({ type: ApiResponse(SmsMessageDto) })
  @ApiConflictResponse({
    description: 'SMS_NOT_READY: no ACTIVE connection with a sender name',
  })
  @ApiTooManyRequestsResponse({
    description: 'SMS_TEST_LIMIT: 5 test SMS an hour per location',
  })
  @Permissions(Write(Claim.LOCATION_SETTINGS))
  @HttpCode(HttpStatus.OK)
  @Post('sms-connection/test')
  async test(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: SendTestSmsDto,
  ): Promise<BaseResponseDto<SmsMessageDto>> {
    return BaseResponseDto.success(
      SmsMessageDto.fromEntity(await this.tests.send(locationId, dto.phone)),
    );
  }
}
