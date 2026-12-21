import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Write } from '../../access/utils/permission.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { HoursChangeInput } from '../../location/hours/interfaces/hours-change-input.interface.js';
import { HoursConflictsRequestDto } from '../dto/hours-conflicts-request.dto.js';
import { HoursConflictsResponseDto } from '../dto/hours-conflicts-response.dto.js';
import { HoursConflictService } from '../services/hours-conflict.service.js';

@ApiTags('Locations')
@Controller('locations/:locationId/hours/conflicts')
export class HoursConflictsController {
  constructor(private readonly conflicts: HoursConflictService) {}

  /** POST: the body is a draft of the hours, not a filter. */
  @ApiOperation({
    summary: 'List visits that conflict with new working hours',
    description: 'Upcoming visits that an edit of the hours would leave outside the working time.',
  })
  @ApiOkResponse({ type: ApiResponse(HoursConflictsResponseDto) })
  @ApiBadRequestResponse({ description: 'LOCATION_HOURS_INVALID, as the save would answer' })
  @Permissions(Write(Claim.LOCATION_SETTINGS))
  @Post()
  @HttpCode(HttpStatus.OK)
  async check(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: HoursConflictsRequestDto,
  ): Promise<BaseResponseDto<HoursConflictsResponseDto>> {
    return BaseResponseDto.success(
      HoursConflictsResponseDto.from(
        await this.conflicts.check(locationId, toChange(dto)),
      ),
    );
  }
}

function toChange(dto: HoursConflictsRequestDto): HoursChangeInput {
  if (dto.week) return { week: dto.week };
  if (dto.override) return { override: dto.override };
  return { deleteOverrideId: dto.deleteOverrideId! };
}
