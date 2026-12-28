import { Controller, Get, Header, Param } from '@nestjs/common';
import {
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { PublicRateLimit } from '../../../shared/decorators/public-rate-limit.decorator.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { PhoneTokenHeader } from '../../loyalty-public/decorators/phone-token-header.decorator.js';
import { GuestPageDto } from '../dto/guest-page.dto.js';
import { GuestPageService } from '../services/guest-page.service.js';

@ApiTags('Public booking')
@Controller('public/booking-pages')
@PublicRateLimit()
export class PublicGuestPageController {
  constructor(private readonly guestPage: GuestPageService) {}

  @ApiOperation({
    summary: 'Get visits and bonuses of a confirmed phone',
    description:
      '«Мои записи и бонусы»: everything of the client in the business of the page, all its locations. A former slug of the page answers too. The client is found only by the phone of the token.',
  })
  @ApiHeader({
    name: 'X-Phone-Token',
    required: true,
    description:
      'phoneToken of a code confirmed on the Klendo site; one of a widget on a site of a salon does not open the page',
  })
  @ApiOkResponse({ type: ApiResponse(GuestPageDto) })
  @ApiUnauthorizedResponse({
    description: 'PHONE_TOKEN_INVALID: delete the token, ask for a code',
  })
  @ApiNotFoundResponse({
    description: 'BOOKING_PAGE_NOT_FOUND: no published page with this slug',
  })
  @Get(':slug/my')
  @Header('Cache-Control', 'no-store')
  async find(
    @Param('slug') slug: string,
    @PhoneTokenHeader() phoneToken: string | undefined,
  ): Promise<BaseResponseDto<GuestPageDto>> {
    return BaseResponseDto.success(await this.guestPage.find(slug, phoneToken));
  }
}
