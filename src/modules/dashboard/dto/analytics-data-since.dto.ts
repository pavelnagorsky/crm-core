import { ApiProperty } from '@nestjs/swagger';

export class AnalyticsDataSinceDto {
  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'First day with data in Klendo (YYYY-MM-DD, location zone): the earliest booking or sale. Null while there is none. Reports start on it and do not compare with a period before it',
  })
  dataSince: string | null;
}
