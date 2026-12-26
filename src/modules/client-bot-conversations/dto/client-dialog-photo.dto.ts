import { ApiProperty } from '@nestjs/swagger';

export class ClientDialogPhotoDto {
  @ApiProperty({ type: String, description: 'Short-lived' })
  url: string;
}
