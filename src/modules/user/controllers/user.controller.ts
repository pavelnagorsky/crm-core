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
import { UpdateUserDto } from '../dto/update-user.dto.js';
import { UserResponseDto } from '../dto/user-response.dto.js';
import { UserService } from '../services/user.service.js';

@ApiTags('Users')
@Controller('users')
export class UserController {
  constructor(private readonly userService: UserService) {}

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

  @ApiOperation({ summary: 'Update the profile of the current user' })
  @ApiOkResponse({ type: ApiResponse(UserResponseDto) })
  @ApiUnauthorizedResponse({ type: UnauthorizedResponseDto })
  @Auth()
  @Put('me')
  async updateMe(
    @TokenPayload() payload: TokenPayloadDto,
    @Body() dto: UpdateUserDto,
  ): Promise<BaseResponseDto<UserResponseDto>> {
    const user = await this.userService.update(payload.sub, dto);
    return BaseResponseDto.success(UserResponseDto.fromEntity(user, payload));
  }
}
