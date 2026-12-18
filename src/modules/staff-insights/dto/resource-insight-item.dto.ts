import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ResourceInsight } from '../interfaces/resource-insight.interface.js';

export class ResourceInsightItemDto {
  @ApiProperty({ type: String })
  staffId: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({
    type: Number,
    description: 'Minutes of booked lines of the resource inside its open time.',
  })
  bookedMinutes: number;

  @ApiProperty({
    type: Number,
    description: 'Open minutes: the shift of the resource minus blocks.',
  })
  openMinutes: number;

  @ApiProperty({ type: Number, description: 'Load, 0 to 100, rounded.' })
  load: number;

  @ApiPrice({ description: 'Prices of the resource lines in completed visits.' })
  revenue: string;

  @ApiProperty({ type: Number, description: 'Completed visits.' })
  visits: number;

  static fromInsight(insight: ResourceInsight): ResourceInsightItemDto {
    const dto = new ResourceInsightItemDto();
    dto.staffId = insight.staffId;
    dto.name = insight.name;
    dto.bookedMinutes = insight.bookedMinutes;
    dto.openMinutes = insight.openMinutes;
    dto.load = insight.load;
    dto.revenue = MoneyUtils.format(insight.revenue);
    dto.visits = insight.visits;
    return dto;
  }
}
