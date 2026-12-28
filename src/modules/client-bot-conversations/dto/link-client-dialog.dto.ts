import { ApiProperty } from '@nestjs/swagger';
import { IsUUID, ValidateIf } from 'class-validator';

/** «Привязать к клиенту». */
export class LinkClientDialogDto {
  @ApiProperty({ type: String, nullable: true, description: 'null: untie' })
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  clientId: string | null;
}
