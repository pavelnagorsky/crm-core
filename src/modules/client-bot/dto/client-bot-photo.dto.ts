import { ApiProperty } from '@nestjs/swagger';

export class ClientBotPhotoDto {
  @ApiProperty({ description: 'For the update with this photo' })
  photoId: string;

  static from(photoId: string): ClientBotPhotoDto {
    return Object.assign(new ClientBotPhotoDto(), { photoId });
  }
}
