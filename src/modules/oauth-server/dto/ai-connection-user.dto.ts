import { ApiProperty } from '@nestjs/swagger';

export class AiConnectionUserDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'Анна Ковалёва' })
  name: string;

  @ApiProperty({ nullable: true })
  email: string | null;
}
