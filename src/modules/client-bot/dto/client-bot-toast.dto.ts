import { ApiProperty } from '@nestjs/swagger';

export class ClientBotToastDto {
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'A short note for the pressed button',
  })
  toast: string | null;

  static from(toast: string | null): ClientBotToastDto {
    return Object.assign(new ClientBotToastDto(), { toast });
  }
}
