import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';

export class ClientDialogMessagesRequestDto {
  @ApiProperty({
    type: String,
    required: false,
    description: 'Id of the oldest message shown already',
  })
  @IsOptional()
  @IsUUID()
  before?: string;
}
