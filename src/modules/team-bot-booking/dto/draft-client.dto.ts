import { ApiProperty } from '@nestjs/swagger';

export class DraftClientDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'Null: a new one or no client',
  })
  id: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'Анна Ковалёва',
    description: 'Null: «Без клиента»',
  })
  name: string | null;

  @ApiProperty({ description: 'Will be added with the booking' })
  isNew: boolean;
}
