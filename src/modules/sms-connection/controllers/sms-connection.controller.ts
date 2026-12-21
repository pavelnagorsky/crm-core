import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiBadRequestResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponseArray } from '../../../shared/dto/api-response-array.dto.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { StrictRateLimit } from '../../../shared/decorators/strict-rate-limit.decorator.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Write } from '../../access/utils/permission.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { SMS_PROVIDER_CATALOG } from '../constants/sms-provider-catalog.constants.js';
import { CheckSmsConnectionResponseDto } from '../dto/check-sms-connection-response.dto.js';
import { CheckSmsConnectionDto } from '../dto/check-sms-connection.dto.js';
import { ConnectSmsConnectionDto } from '../dto/connect-sms-connection.dto.js';
import { SmsConnectionDto } from '../dto/sms-connection.dto.js';
import { SmsProviderInfoDto } from '../dto/sms-provider-info.dto.js';
import { SmsSenderDto } from '../dto/sms-sender.dto.js';
import { SmsConnectionService } from '../services/sms-connection.service.js';

const LOGIN_REFUSED =
  'SMS_AUTH_FAILED { reason: SmsErrorCode }: the service refused the login';
const UNAVAILABLE = 'SMS_PROVIDER_UNAVAILABLE: the service did not answer';

@ApiTags('SMS connection')
@Controller()
export class SmsConnectionController {
  constructor(private readonly connections: SmsConnectionService) {}

  @ApiOperation({
    summary: 'List SMS providers',
    description: 'SMS services a location can connect.',
  })
  @ApiOkResponse({ type: ApiResponseArray(SmsProviderInfoDto) })
  @Auth()
  @Get('sms-providers')
  providers(): BaseResponseDto<SmsProviderInfoDto[]> {
    return BaseResponseDto.success(
      SMS_PROVIDER_CATALOG.map(SmsProviderInfoDto.fromInfo),
    );
  }

  @ApiOperation({
    summary: 'Check an SMS connection',
    description:
      'Logs in to an SMS service and lists its sender names. Stores nothing.',
  })
  @ApiOkResponse({ type: ApiResponse(CheckSmsConnectionResponseDto) })
  @ApiBadRequestResponse({ description: LOGIN_REFUSED })
  @ApiBadGatewayResponse({ description: UNAVAILABLE })
  @Permissions(Write(Claim.LOCATION_SETTINGS))
  @StrictRateLimit()
  @HttpCode(HttpStatus.OK)
  @Post('locations/:locationId/sms-connection/check')
  async check(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: CheckSmsConnectionDto,
  ): Promise<BaseResponseDto<CheckSmsConnectionResponseDto>> {
    const senders = await this.connections.check(locationId, dto);
    return BaseResponseDto.success({
      senders: senders.map(SmsSenderDto.fromSender),
    });
  }

  @ApiOperation({
    summary: 'Connect an SMS service',
    description:
      'Connects or replaces the SMS service of a location. The login is checked again.',
  })
  @ApiOkResponse({ type: ApiResponse(SmsConnectionDto) })
  @ApiBadRequestResponse({
    description: `${LOGIN_REFUSED}; SMS_SENDER_NOT_AVAILABLE: the name is not ready in the service`,
  })
  @ApiBadGatewayResponse({ description: UNAVAILABLE })
  @Permissions(Write(Claim.LOCATION_SETTINGS))
  @StrictRateLimit()
  @Put('locations/:locationId/sms-connection')
  async connect(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: ConnectSmsConnectionDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<SmsConnectionDto>> {
    const connected = await this.connections.connect(
      locationId,
      {
        provider: dto.provider,
        login: dto.login,
        secret: dto.secret,
        sender: dto.sender,
      },
      token.sub,
    );
    return BaseResponseDto.success(SmsConnectionDto.fromConnection(connected));
  }

  @ApiOperation({
    summary: 'Disconnect the SMS service',
    description: 'Settings and the log stay.',
  })
  @ApiNoContentResponse()
  @Permissions(Write(Claim.LOCATION_SETTINGS))
  @Delete('locations/:locationId/sms-connection')
  @HttpCode(HttpStatus.NO_CONTENT)
  async disconnect(
    @Param('locationId', ParseUUIDPipe) locationId: string,
  ): Promise<void> {
    await this.connections.disconnect(locationId);
  }
}
