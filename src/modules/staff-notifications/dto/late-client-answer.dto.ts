import { ApiProperty } from '@nestjs/swagger';

export class LateClientAnswerDto {
  @ApiProperty({
    type: Boolean,
    description: 'False: somebody of the team has answered before',
  })
  isFirst: boolean;
}
