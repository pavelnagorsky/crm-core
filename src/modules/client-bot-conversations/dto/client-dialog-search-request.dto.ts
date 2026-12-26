import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationRequestDto } from '../../../shared/dto/pagination-request.dto.js';
import { ClientDialogFilter } from '../enums/client-dialog-filter.enum.js';

/** Chats of the bot of a location: those who wait for an answer first, then by the last message. */
export class ClientDialogSearchRequestDto extends PaginationRequestDto {
  @ApiProperty({
    enum: ClientDialogFilter,
    enumName: 'ClientDialogFilter',
    default: ClientDialogFilter.ALL,
    required: false,
  })
  @IsOptional()
  @IsEnum(ClientDialogFilter)
  filter: ClientDialogFilter = ClientDialogFilter.ALL;

  @ApiProperty({
    type: String,
    required: false,
    description:
      'The name in Telegram or of the client; 3 or more digits also match the phone',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}
