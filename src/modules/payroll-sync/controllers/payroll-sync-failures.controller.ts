import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiResponseArray } from '../../../shared/dto/api-response-array.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read } from '../../access/utils/permission.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { PayrollSyncFailureDto } from '../dto/payroll-sync-failure.dto.js';
import { PayrollSyncFailuresService } from '../services/payroll-sync-failures.service.js';

@ApiTags('Payroll')
@Controller('locations/:locationId/payroll')
export class PayrollSyncFailuresController {
  constructor(private readonly failures: PayrollSyncFailuresService) {}

  @ApiOperation({
    summary: 'List payroll sync failures',
    description:
      'Visits, sales and group sessions whose commissions could not be written. Their events failed in the payroll sync after every retry. They do not block calculation or approval and are replayed automatically (on deploy and hourly); the commission then lands as usual: in its own day when that period is open, otherwise as a correction in the next open one. Oldest first, one item per visit, sale or group session.',
  })
  @ApiOkResponse({ type: ApiResponseArray(PayrollSyncFailureDto) })
  @Permissions(Read(Claim.PAYROLL))
  @Get('sync-failures')
  async list(
    @Param('locationId', ParseUUIDPipe) locationId: string,
  ): Promise<BaseResponseDto<PayrollSyncFailureDto[]>> {
    const failures = await this.failures.list(locationId);
    return BaseResponseDto.success(
      failures.map(PayrollSyncFailureDto.fromEntity),
    );
  }
}
