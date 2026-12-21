import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import {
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
import { StaffStatusImpactResponseDto } from '../dto/staff-status-impact-response.dto.js';
import { StaffStatusImpactService } from '../services/staff-status-impact.service.js';

@ApiTags('Staff insights')
@Controller()
export class StaffStatusImpactController {
  constructor(private readonly impact: StaffStatusImpactService) {}

  @ApiOperation({
    summary: 'Preview the impact of a staff status change',
    description:
      'What deactivating, deleting or activating a staff member does. For the confirmation dialogs: future visits that stay in the journal, the first day whose shifts a deactivation removes, whether the login goes, whether the card can be deleted and the seats of the plan.',
  })
  @ApiOkResponse({ type: ApiResponse(StaffStatusImpactResponseDto) })
  @ApiNotFoundResponse({ description: 'Staff member not found' })
  @Permissions(Write(Claim.STAFF))
  @Get('locations/:locationId/staff-insights/:id/status-impact')
  async statusImpact(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<BaseResponseDto<StaffStatusImpactResponseDto>> {
    return BaseResponseDto.success(
      StaffStatusImpactResponseDto.fromImpact(
        await this.impact.get(locationId, id),
      ),
    );
  }
}
