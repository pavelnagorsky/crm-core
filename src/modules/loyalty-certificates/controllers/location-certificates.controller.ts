import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Write } from '../../access/utils/permission.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { CertificateSendChannelsDto } from '../dto/certificate-send-channels.dto.js';
import { SendCertificateResultDto } from '../dto/send-certificate-result.dto.js';
import { SendCertificateDto } from '../dto/send-certificate.dto.js';
import { CertificateSendService } from '../services/certificate-send.service.js';

@ApiTags('Loyalty')
@Controller('locations/:locationId/certificates')
export class LocationCertificatesController {
  constructor(private readonly sending: CertificateSendService) {}

  @ApiOperation({
    summary: 'List send channels of gift certificates',
    description:
      'Channels a certificate can be sent by from the location. Settings with the connection are open only to location.settings:write, so the send window asks here.',
  })
  @ApiOkResponse({ type: ApiResponse(CertificateSendChannelsDto) })
  @Permissions([Write(Claim.LOYALTY), Write(Claim.ORDER)])
  @Get('send-channels')
  async channels(
    @Param('locationId', ParseUUIDPipe) locationId: string,
  ): Promise<BaseResponseDto<CertificateSendChannelsDto>> {
    return BaseResponseDto.success(await this.sending.channels(locationId));
  }

  @ApiOperation({
    summary: 'Send a gift certificate',
    description:
      'Sends its link by SMS and email. Only an ACTIVE certificate of the brand of the location. The SMS goes through the connection of the location with the text textCertificateLink, the email from the salon through Klendo mail. The number and the address are not saved and create no client.',
  })
  @ApiOkResponse({ type: ApiResponse(SendCertificateResultDto) })
  @ApiBadRequestResponse({ description: 'VALIDATION_ERROR: neither phone nor email' })
  @ApiNotFoundResponse({ description: 'CERTIFICATE_NOT_FOUND' })
  @ApiConflictResponse({
    description:
      'SMS_NOT_CONNECTED (a phone without a connection, the email is not sent either); CERTIFICATE_VOIDED; CERTIFICATE_EXPIRED; CERTIFICATE_NOT_USABLE (USED).',
  })
  @Permissions([Write(Claim.LOYALTY), Write(Claim.ORDER)])
  @Post(':id/send')
  @HttpCode(HttpStatus.OK)
  async send(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SendCertificateDto,
  ): Promise<BaseResponseDto<SendCertificateResultDto>> {
    return BaseResponseDto.success(
      SendCertificateResultDto.fromResult(
        await this.sending.send(locationId, id, dto),
      ),
    );
  }
}
