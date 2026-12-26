import { ApiProperty } from '@nestjs/swagger';

export class ClientDialogPhotoIdDto {
  @ApiProperty({ type: String, description: '`photoId` of an answer' })
  photoId: string;
}
