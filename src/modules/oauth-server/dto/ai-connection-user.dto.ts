import { ApiProperty } from '@nestjs/swagger';

export class AiConnectionUserDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'Анна Ковалёва' })
  name: string;

  @ApiProperty({ type: String, nullable: true })
  email: string | null;
}
