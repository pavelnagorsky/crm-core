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
} from '@nestjs/common';
import {
  ApiForbiddenResponse,
  ApiGoneResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AiConnectionKind, AiAccessLevel } from '@prisma/client';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { BrandService } from '../../brand/services/brand.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { ApproveAiConnectionDto } from '../dto/approve-ai-connection.dto.js';
import { ConsentRequestResponseDto } from '../dto/consent-request-response.dto.js';
import { RedirectUrlResponseDto } from '../dto/redirect-url-response.dto.js';
import { ConsentRequestState } from '../enums/consent-request-state.enum.js';
import { ConnectionChoice } from '../interfaces/connection-choice.interface.js';
import { AiConsentAccessService } from '../services/ai-consent-access.service.js';
import { OAuthConsentService } from '../services/oauth-consent.service.js';
import { redirectHost } from '../utils/redirect-url.js';

/** The consent screen «Разрешить доступ» of the cabinet. Tokens come in the Authorization header, no cookies. */
@ApiTags('AI agents')
@Controller('oauth/requests')
@Auth()
export class OAuthConsentController {
  constructor(
    private readonly consent: OAuthConsentService,
    private readonly access: AiConsentAccessService,
    private readonly locations: LocationService,
    private readonly brands: BrandService,
  ) {}

  @Get(':id')
  @ApiOperation({
    summary: 'A started AI agent connection for the consent screen',
    description:
      'Reading binds nothing; the account that approves owns the connection. state=ok: the program, the platform option and the brands with ' +
      'locations where the person may connect, with the sections an agent would see; forbidden: nothing to connect; ' +
      'expired: expired, already approved or unknown.',
  })
  @ApiOkResponse({ type: ApiResponse(ConsentRequestResponseDto) })
  async read(
    @Param('id', ParseUUIDPipe) id: string,
    @TokenPayload() user: TokenPayloadDto,
  ): Promise<BaseResponseDto<ConsentRequestResponseDto>> {
    const { request, denyUrl } = await this.consent.open(id);
    if (!request)
      return BaseResponseDto.success(
        ConsentRequestResponseDto.from({
          state: ConsentRequestState.EXPIRED,
          clientName: null,
          redirectHost: null,
          expiresAt: null,
          platform: false,
          brands: [],
          denyUrl,
        }),
      );
    const platform = this.access.canConnectPlatform(user);
    const brands = await this.access.brandOptions(user);
    return BaseResponseDto.success(
      ConsentRequestResponseDto.from({
        state:
          platform || brands.length
            ? ConsentRequestState.OK
            : ConsentRequestState.FORBIDDEN,
        clientName: request.clientName,
        redirectHost: redirectHost(request.redirectUri),
        expiresAt: request.expiresAt,
        platform,
        brands,
        denyUrl,
      }),
    );
  }

  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: '«Разрешить»: issue the code for the program',
    description:
      '{ brandId, locationIds, level } needs ai.connection write in every location of the brand; ' +
      '{ platform: true } needs a platform admin. Answers the program address to open.',
  })
  @ApiOkResponse({ type: ApiResponse(RedirectUrlResponseDto) })
  @ApiForbiddenResponse({
    description:
      'No ai.connection in a location, a deleted brand or location, or a location outside the brand',
  })
  @ApiGoneResponse({ description: 'AI_CONNECTION_REQUEST_EXPIRED' })
  async approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveAiConnectionDto,
    @TokenPayload() user: TokenPayloadDto,
  ): Promise<BaseResponseDto<RedirectUrlResponseDto>> {
    const choice = await this.checkedChoice(dto, user);
    return BaseResponseDto.success(
      new RedirectUrlResponseDto(
        await this.consent.approve(id, user.sub, choice),
      ),
    );
  }

  @Post(':id/deny')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: '«Отмена»: the program gets access_denied',
    description:
      'Also the way back from the «С этим аккаунтом нельзя подключить ИИ-агента» screen.',
  })
  @ApiOkResponse({ type: ApiResponse(RedirectUrlResponseDto) })
  @ApiGoneResponse({ description: 'AI_CONNECTION_REQUEST_EXPIRED' })
  async deny(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<BaseResponseDto<RedirectUrlResponseDto>> {
    return BaseResponseDto.success(
      new RedirectUrlResponseDto(await this.consent.deny(id)),
    );
  }

  private async checkedChoice(
    dto: ApproveAiConnectionDto,
    user: TokenPayloadDto,
  ): Promise<ConnectionChoice> {
    if (dto.platform) {
      if (!this.access.canConnectPlatform(user)) throw new ForbiddenException();
      return {
        kind: AiConnectionKind.PLATFORM,
        brandId: null,
        locationIds: [],
        level: AiAccessLevel.WRITE,
      };
    }
    const brandId = dto.brandId!;
    const locationIds = dto.locationIds!;
    const [found, activeBrands] = await Promise.all([
      this.locations.findActiveByIds(locationIds),
      this.brands.findActiveIds([brandId]),
    ]);
    if (
      !activeBrands.has(brandId) ||
      found.length !== locationIds.length ||
      found.some((location) => location.brandId !== brandId) ||
      !this.access.canConnect(user, brandId, locationIds)
    )
      throw new ForbiddenException();
    return {
      kind: AiConnectionKind.BRAND,
      brandId,
      locationIds,
      level: dto.level!,
    };
  }
}
