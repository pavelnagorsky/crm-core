import { Body, Controller, Get, Put } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { UnauthorizedResponseDto } from '../../../shared/dto/unauthorized-response.dto.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { TrafficTouchDto } from '../../booking-traffic/dto/traffic-touch.dto.js';
import { UpdateUserDto } from '../dto/update-user.dto.js';
import { UserResponseDto } from '../dto/user-response.dto.js';
import { SignUpSourceService } from '../services/sign-up-source.service.js';
import { UserService } from '../services/user.service.js';

@ApiTags('Users')
@Controller('users')
export class UserController {
  constructor(
    private readonly userService: UserService,
    private readonly signUpSource: SignUpSourceService,
  ) {}

  @ApiOperation({ summary: 'Get the profile of the current user' })
  @ApiOkResponse({ type: ApiResponse(UserResponseDto) })
  @ApiUnauthorizedResponse({ type: UnauthorizedResponseDto })
  @Auth()
  @Get('me')
  async me(
    @TokenPayload() payload: TokenPayloadDto,
  ): Promise<BaseResponseDto<UserResponseDto>> {
    const user = await this.userService.findById(payload.sub);
    return BaseResponseDto.success(UserResponseDto.fromEntity(user, payload));
  }

  @ApiOperation({
    summary: 'Update the profile of the current user',
    description:
      'Conflict PHONE_ALREADY_IN_USE when another account has this phone. An empty phone (null) removes it.',
  })
  @ApiOkResponse({ type: ApiResponse(UserResponseDto) })
  @ApiUnauthorizedResponse({ type: UnauthorizedResponseDto })
  @Auth()
  @Put('me')
  async updateMe(
    @TokenPayload() payload: TokenPayloadDto,
    @Body() dto: UpdateUserDto,
  ): Promise<BaseResponseDto<UserResponseDto>> {
    const user = await this.userService.updateProfile(payload.sub, dto);
    return BaseResponseDto.success(UserResponseDto.fromEntity(user, payload));
  }

  @ApiOperation({
    summary: 'Save where the new user came from',
    description:
      'The first visit to the site, sent raw once after the registration. An empty body is a direct visit. Kept only for an account younger than 7 days without a source; otherwise nothing changes.',
  })
  @ApiOkResponse({ type: BaseResponseDto })
  @ApiUnauthorizedResponse({ type: UnauthorizedResponseDto })
  @Auth()
  @Put('me/sign-up-touch')
  async saveSignUpTouch(
    @TokenPayload() payload: TokenPayloadDto,
    @Body() dto: TrafficTouchDto,
  ): Promise<BaseResponseDto> {
    await this.signUpSource.save(payload.sub, dto);
    return BaseResponseDto.success();
  }
}
