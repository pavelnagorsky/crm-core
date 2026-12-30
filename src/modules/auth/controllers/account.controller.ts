import { Body, Controller, Get, Post, Res } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { cookieConfig } from '../../../config/cookie.config.js';
import { StrictRateLimit } from '../../../shared/decorators/strict-rate-limit.decorator.js';
import { ApiResponseArray } from '../../../shared/dto/api-response-array.dto.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { UnauthorizedResponseDto } from '../../../shared/dto/unauthorized-response.dto.js';
import { Auth } from '../decorators/auth.decorator.js';
import { Cookies } from '../decorators/cookies.decorator.js';
import { TokenPayload } from '../decorators/token-payload.decorator.js';
import { UserAgent } from '../decorators/user-agent.decorator.js';
import { AccountSessionDto } from '../dto/account-session.dto.js';
import { AuthDto } from '../dto/auth.dto.js';
import { ChangeEmailDto } from '../dto/change-email.dto.js';
import { ChangePasswordDto } from '../dto/change-password.dto.js';
import { RequestEmailChangeDto } from '../dto/request-email-change.dto.js';
import { TokenPayloadDto } from '../dto/token-payload.dto.js';
import { CookiesEnum } from '../enums/cookies.enum.js';
import { ITokens } from '../interfaces/tokens.interface.js';
import { AccountCredentialsService } from '../services/account-credentials.service.js';
import { AccountSessionsService } from '../services/account-sessions.service.js';

/**
 * How the signed-in person signs in. The access token is required everywhere: the refresh cookie goes with requests of
 * any site, so it only tells which session is this one.
 */
@ApiTags('Auth')
@ApiUnauthorizedResponse({ type: UnauthorizedResponseDto })
@Auth()
@Controller('auth')
export class AccountController {
  constructor(
    private readonly sessions: AccountSessionsService,
    private readonly credentials: AccountCredentialsService,
  ) {}

  @ApiOperation({
    summary: 'Browsers where the current user is signed in',
    description: 'This browser first, then the latest active.',
  })
  @ApiOkResponse({ type: ApiResponseArray(AccountSessionDto) })
  @Get('sessions')
  async findSessions(
    @TokenPayload() payload: TokenPayloadDto,
    @Cookies(CookiesEnum.REFRESH_TOKEN) refreshToken: string | undefined,
  ): Promise<BaseResponseDto<AccountSessionDto[]>> {
    const sessions = await this.sessions.list(payload.sub, refreshToken);
    return BaseResponseDto.success(sessions.map(AccountSessionDto.fromSession));
  }

  @ApiOperation({
    summary: 'Sign out on other devices',
    description:
      'Other browsers stop at once. The connected Telegram and AI agents go on. Returns a new access token and sets a new refresh token cookie for this browser.',
  })
  @ApiCreatedResponse({ type: ApiResponse(AuthDto) })
  @Post('sessions/end-others')
  async endOtherSessions(
    @TokenPayload() payload: TokenPayloadDto,
    @UserAgent() userAgent: string | null,
    @Res({ passthrough: true }) res: Response,
  ): Promise<BaseResponseDto<AuthDto>> {
    return this.signedIn(
      res,
      await this.sessions.endOthers(payload.sub, userAgent),
    );
  }

  @ApiOperation({
    summary: 'Change or set the password',
    description:
      'Confirmed by the current password or by a code of POST /auth/reset-password-request (an account without a password or with a forgotten one). Other browsers, the connected Telegram and AI agents stop. Returns a new access token and sets a new refresh token cookie for this browser.',
  })
  @ApiCreatedResponse({ type: ApiResponse(AuthDto) })
  @ApiBadRequestResponse({
    description:
      'INVALID_CURRENT_PASSWORD; INVALID_RESET_CODE: the code is wrong, used, expired or has run out of attempts',
  })
  @ApiConflictResponse({
    description:
      'PASSWORD_NOT_SET: the account has no password, only a code sets the first one',
  })
  @StrictRateLimit()
  @Post('password')
  async changePassword(
    @TokenPayload() payload: TokenPayloadDto,
    @Body() dto: ChangePasswordDto,
    @UserAgent() userAgent: string | null,
    @Res({ passthrough: true }) res: Response,
  ): Promise<BaseResponseDto<AuthDto>> {
    return this.signedIn(
      res,
      await this.credentials.changePassword(payload.sub, dto, userAgent),
    );
  }

  @ApiOperation({
    summary: 'Send a code to the new email',
    description:
      'The account keeps the old email until the code comes back to POST /auth/email. The code lives 15 minutes.',
  })
  @ApiCreatedResponse({ type: BaseResponseDto })
  @ApiBadRequestResponse({ description: 'INVALID_CURRENT_PASSWORD' })
  @ApiConflictResponse({
    description:
      'EMAIL_ALREADY_IN_USE: another account has this email; PASSWORD_NOT_SET: set a password first, without it the old social sign-in would open a new empty account',
  })
  @ApiTooManyRequestsResponse({
    description: 'RESET_CODE_RESEND_TOO_SOON: less than 60 seconds passed',
  })
  @StrictRateLimit()
  @Post('email/code')
  async requestEmailChange(
    @TokenPayload() payload: TokenPayloadDto,
    @Body() dto: RequestEmailChangeDto,
  ): Promise<BaseResponseDto> {
    await this.credentials.requestEmailChange(payload.sub, dto);
    return BaseResponseDto.success();
  }

  @ApiOperation({
    summary: 'Change the email by the code',
    description:
      'The email is the one the code was sent to. The old address gets a letter about it. Sessions go on.',
  })
  @ApiCreatedResponse({ type: BaseResponseDto })
  @ApiBadRequestResponse({ description: 'INVALID_RESET_CODE' })
  @ApiConflictResponse({ description: 'EMAIL_ALREADY_IN_USE' })
  @StrictRateLimit()
  @Post('email')
  async changeEmail(
    @TokenPayload() payload: TokenPayloadDto,
    @Body() dto: ChangeEmailDto,
  ): Promise<BaseResponseDto> {
    await this.credentials.changeEmail(payload.sub, dto.code);
    return BaseResponseDto.success();
  }

  private signedIn(res: Response, tokens: ITokens): BaseResponseDto<AuthDto> {
    res.cookie(CookiesEnum.REFRESH_TOKEN, tokens.refreshToken, cookieConfig);
    return BaseResponseDto.success(new AuthDto(tokens.accessToken));
  }
}
