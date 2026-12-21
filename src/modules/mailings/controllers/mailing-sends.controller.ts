import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read } from '../../access/utils/permission.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { MailingSendSearchRequestDto } from '../dto/mailing-send-search-request.dto.js';
import { MailingSendSearchResponseDto } from '../dto/mailing-send-search-response.dto.js';
import { MailingSendsService } from '../services/mailing-sends.service.js';

@ApiTags('Mailings')
@Controller('brands/:brandId/mailings/sends')
export class MailingSendsController {
  constructor(private readonly sends: MailingSendsService) {}

  @ApiOperation({
    summary: 'List the mailing log',
    description:
      'Newest first. Status: SKIPPED - a skip with its reason; CANCELLED - the SMS was dropped before sending (the client booked or opted out); otherwise the SMS status, every final failure as FAILED. booking - the booking attributed to the message (last touch, 14 days).',
  })
  @ApiOkResponse({ type: ApiResponse(MailingSendSearchResponseDto) })
  @Permissions(Read(Claim.MAILING))
  @Get()
  async list(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Query() query: MailingSendSearchRequestDto,
  ): Promise<BaseResponseDto<MailingSendSearchResponseDto>> {
    return BaseResponseDto.success(await this.sends.page(brandId, query));
  }
}
