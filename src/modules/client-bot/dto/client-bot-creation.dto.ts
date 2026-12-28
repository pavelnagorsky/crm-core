import { ApiProperty } from '@nestjs/swagger';

export class ClientBotCreationDto {
  @ApiProperty({ example: 'https://t.me/klendo_team_bot?start=nb_…' })
  url: string;

  @ApiProperty()
  expiresAt: Date;

  static from(creation: {
    url: string;
    expiresAt: Date;
  }): ClientBotCreationDto {
    return Object.assign(new ClientBotCreationDto(), creation);
  }
}
