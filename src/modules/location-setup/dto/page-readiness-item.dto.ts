import { ApiProperty } from '@nestjs/swagger';
import { PageReadinessKey } from '../enums/page-readiness-key.enum.js';
import { PageReadinessStatus } from '../enums/page-readiness-status.enum.js';

export class PageReadinessItemDto {
  @ApiProperty({ enum: PageReadinessKey, enumName: 'PageReadinessKey' })
  key: PageReadinessKey;

  @ApiProperty({ enum: PageReadinessStatus, enumName: 'PageReadinessStatus' })
  status: PageReadinessStatus;

  @ApiProperty({
    type: Number,
    description: 'Filled parts: contacts, or staff members with a photo',
  })
  done: number;

  @ApiProperty({ type: Number })
  total: number;
}
