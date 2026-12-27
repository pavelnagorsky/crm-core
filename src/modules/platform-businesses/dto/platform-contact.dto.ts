import { ApiProperty } from '@nestjs/swagger';
import { PlatformContactKind } from '../enums/platform-contact-kind.enum.js';

export class PlatformContactDto {
  @ApiProperty({
    enum: PlatformContactKind,
    enumName: 'PlatformContactKind',
    description: 'Whose contact it is',
  })
  kind: PlatformContactKind;

  @ApiProperty({ type: String, nullable: true })
  name: string | null;

  @ApiProperty({ description: 'A phone; an email for OWNER_EMAIL' })
  value: string;
}
