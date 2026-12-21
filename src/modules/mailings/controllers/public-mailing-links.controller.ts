import { Controller, Get, Header, Param } from '@nestjs/common';
import { ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { StrictRateLimit } from '../../../shared/decorators/strict-rate-limit.decorator.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { MailingLinkDto } from '../dto/mailing-link.dto.js';
import { MailingLinksService } from '../services/mailing-links.service.js';

@ApiTags('Mailings')
@Controller('public/mailing-links')
export class PublicMailingLinksController {
  constructor(private readonly links: MailingLinksService) {}

  @ApiOperation({
    summary: 'Open a mailing link',
    description:
      'The link of a mailing SMS (<domain>/r/<code>). The booking page with the service, staff and promotion of the message. After 60 days only the page and utm. An unpublished page gives way to another published page of the location; a promotion that is no longer live is dropped.',
  })
  @ApiOkResponse({ type: ApiResponse(MailingLinkDto) })
  @ApiNotFoundResponse({
    description: 'MAILING_LINK_NOT_FOUND: unknown code, or the location has no published booking page',
  })
  @StrictRateLimit()
  @Get(':code')
  @Header('Cache-Control', 'no-store')
  async resolve(@Param('code') code: string): Promise<BaseResponseDto<MailingLinkDto>> {
    return BaseResponseDto.success(await this.links.resolve(code));
  }
}
