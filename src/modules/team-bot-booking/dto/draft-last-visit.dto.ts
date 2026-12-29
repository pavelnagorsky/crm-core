import { ApiProperty } from '@nestjs/swagger';

/** «Как в прошлый раз». */
export class DraftLastVisitDto {
  @ApiProperty({ example: '2026-11-12' })
  day: string;

  @ApiProperty({ type: String, isArray: true })
  services: string[];

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Null: several masters, or the master does not do it any more',
  })
  staff: string | null;
}
