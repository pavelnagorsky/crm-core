import { ApiProperty } from '@nestjs/swagger';

/** Another booking the person did not finish today. */
export class DraftUnfinishedDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ type: String, nullable: true })
  client: string | null;

  @ApiProperty({ type: String, nullable: true, example: '2026-12-05' })
  day: string | null;

  @ApiProperty({ type: String, nullable: true, example: '16:00' })
  time: string | null;
}
