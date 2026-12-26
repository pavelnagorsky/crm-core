import { ApiProperty } from '@nestjs/swagger';
import { ClientBot } from '@prisma/client';
import { ClientBotDto } from './client-bot.dto.js';

export class AdminClientBotDto extends ClientBotDto {
  @ApiProperty({ format: 'uuid' })
  brandId: string;

  @ApiProperty()
  brandName: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Why Telegram does not work with it',
  })
  errorCode: string | null;

  @ApiProperty({ type: Date, nullable: true })
  checkedAt: Date | null;

  @ApiProperty()
  createdAt: Date;

  static fromBrand(
    bot: ClientBot & { brand: { name: string } },
  ): AdminClientBotDto {
    return Object.assign(new AdminClientBotDto(), ClientBotDto.from(bot), {
      brandId: bot.brandId,
      brandName: bot.brand.name,
      errorCode: bot.errorCode,
      checkedAt: bot.checkedAt,
      createdAt: bot.createdAt,
    });
  }
}
