import { ApiProperty } from '@nestjs/swagger';

/** The created cards: one person, or one or more resources created at once. */
export class StaffCreateResponseDto {
  @ApiProperty({ type: [String], description: 'In the order of their numbers' })
  ids: string[];
}
