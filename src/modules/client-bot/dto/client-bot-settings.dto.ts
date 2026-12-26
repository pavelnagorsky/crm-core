import { ApiProperty } from '@nestjs/swagger';
import { UploadFileResponseDto } from '../../files/dto/upload-file-response.dto.js';
import { ClientBotSettingsView } from '../interfaces/client-bot-settings-view.interface.js';
import { ClientBotLocationDto } from './client-bot-location.dto.js';

export class ClientBotSettingsDto {
  @ApiProperty({ type: String, nullable: true })
  greeting: string | null;

  @ApiProperty({ type: String, nullable: true })
  about: string | null;

  @ApiProperty({
    type: () => UploadFileResponseDto,
    nullable: true,
    description: 'The own logo of the bot; null: the logo of the business',
  })
  logo: UploadFileResponseDto | null;

  @ApiProperty()
  aiEnabled: boolean;

  @ApiProperty({
    description: 'No daily limit for people who have not shared a phone',
  })
  guestCapOff: boolean;

  @ApiProperty({ type: () => ClientBotLocationDto, isArray: true })
  locations: ClientBotLocationDto[];

  static from(view: ClientBotSettingsView): ClientBotSettingsDto {
    return Object.assign(new ClientBotSettingsDto(), {
      greeting: view.greeting,
      about: view.about,
      logo: view.logoFile && UploadFileResponseDto.fromEntity(view.logoFile),
      aiEnabled: view.aiEnabled,
      guestCapOff: view.guestCapOff,
      locations: view.locations.map(ClientBotLocationDto.from),
    });
  }
}
