import { ApiProperty } from '@nestjs/swagger';

export class ShownPhoneDto {
  @ApiProperty({
    example: '+375 29 123-45-67',
    description: '«···-45-67» when the person may not see the whole one',
  })
  text: string;

  @ApiProperty()
  whole: boolean;
}
