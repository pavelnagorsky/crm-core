import { ApiProperty } from '@nestjs/swagger';

export class AiUsageRequestsDto {
  @ApiProperty()
  used: number;

  @ApiProperty()
  limit: number;

  @ApiProperty({
    description: 'The limit is set for this brand, not by its plan',
  })
  isOwnLimit: boolean;

  @ApiProperty({
    type: String,
    format: 'date',
    nullable: true,
    description: 'Null: a trial, it is not renewed',
  })
  renewsOn: string | null;
}
