import {
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { PaginationRequestDto } from '../../../shared/dto/pagination-request.dto.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { PlatformAdminGuard } from '../../auth/guards/platform-admin.guard.js';
import { PlatformUserCardDto } from '../dto/platform-user-card.dto.js';
import { PlatformUserSignInDto } from '../dto/platform-user-sign-in.dto.js';
import { PlatformUserSignInsResponseDto } from '../dto/platform-user-sign-ins-response.dto.js';
import { PlatformUserDto } from '../dto/platform-user.dto.js';
import { PlatformUsersRequestDto } from '../dto/platform-users-request.dto.js';
import { PlatformUsersResponseDto } from '../dto/platform-users-response.dto.js';
import { PlatformUsersSummaryRequestDto } from '../dto/platform-users-summary-request.dto.js';
import { PlatformUsersSummaryDto } from '../dto/platform-users-summary.dto.js';
import { PlatformUsersService } from '../services/platform-users.service.js';

@ApiTags('Platform users')
@Controller('admin/platform/users')
@UseGuards(PlatformAdminGuard)
@Auth()
@ApiForbiddenResponse({ description: 'Only platform administrators' })
export class PlatformUsersController {
  constructor(private readonly users: PlatformUsersService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'People of the platform',
    description: 'The newest registrations first.',
  })
  @ApiOkResponse({ type: ApiResponse(PlatformUsersResponseDto) })
  async search(
    @Query() dto: PlatformUsersRequestDto,
  ): Promise<BaseResponseDto<PlatformUsersResponseDto>> {
    const { items, totalItems } = await this.users.search(
      dto,
      dto.page,
      dto.pageSize,
      dto.orderBy,
      dto.orderDirection,
    );
    return BaseResponseDto.success(
      new PlatformUsersResponseDto(
        items.map((item) => PlatformUserDto.fromItem(item)),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @Get('summary')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Tiles and tab numbers of the people list' })
  @ApiOkResponse({ type: ApiResponse(PlatformUsersSummaryDto) })
  async summary(
    @Query() dto: PlatformUsersSummaryRequestDto,
  ): Promise<BaseResponseDto<PlatformUsersSummaryDto>> {
    return BaseResponseDto.success(
      PlatformUsersSummaryDto.fromSummary(await this.users.summary(dto)),
    );
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'A person: contacts, businesses and last visits' })
  @ApiOkResponse({ type: ApiResponse(PlatformUserCardDto) })
  @ApiNotFoundResponse({ description: 'User not found' })
  async card(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<BaseResponseDto<PlatformUserCardDto>> {
    return BaseResponseDto.success(
      PlatformUserCardDto.fromCard(await this.users.card(id)),
    );
  }

  @Get(':id/sign-ins')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Sign-ins of a person for 90 days',
    description: 'The newest first. A token refresh is not a sign-in.',
  })
  @ApiOkResponse({ type: ApiResponse(PlatformUserSignInsResponseDto) })
  @ApiNotFoundResponse({ description: 'User not found' })
  async signIns(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() dto: PaginationRequestDto,
  ): Promise<BaseResponseDto<PlatformUserSignInsResponseDto>> {
    const { items, totalItems } = await this.users.signIns(
      id,
      dto.page,
      dto.pageSize,
    );
    return BaseResponseDto.success(
      new PlatformUserSignInsResponseDto(
        items.map((item) => PlatformUserSignInDto.fromEntity(item)),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @Post(':id/resend-confirmation')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Send the email confirmation letter again' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'User not found' })
  @ApiConflictResponse({
    description: 'EMAIL_ALREADY_CONFIRMED, USER_HAS_NO_EMAIL',
  })
  @ApiTooManyRequestsResponse({
    description: 'EMAIL_CONFIRMATION_RESEND_TOO_SOON',
  })
  resendConfirmation(
    @TokenPayload() payload: TokenPayloadDto,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.users.resendConfirmation(payload.sub, id);
  }

  @Post(':id/send-password-help')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Send a letter with a link to the password reset page',
  })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'User not found' })
  @ApiConflictResponse({ description: 'USER_HAS_NO_EMAIL' })
  sendPasswordHelp(
    @TokenPayload() payload: TokenPayloadDto,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.users.sendPasswordHelp(payload.sub, id);
  }

  @Post(':id/end-sessions')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Sign a person out everywhere',
    description: 'Their Telegram and AI agents are disconnected too.',
  })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'User not found' })
  @ApiConflictResponse({ description: 'CANNOT_END_OWN_SESSIONS' })
  endSessions(
    @TokenPayload() payload: TokenPayloadDto,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.users.endSessions(payload.sub, id);
  }
}
