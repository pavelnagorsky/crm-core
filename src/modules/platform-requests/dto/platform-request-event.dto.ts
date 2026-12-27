import { ApiProperty } from '@nestjs/swagger';
import { PlatformRequestEvent, PlatformRequestEventKind } from '@prisma/client';

export class PlatformRequestEventDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({
    enum: PlatformRequestEventKind,
    enumName: 'PlatformRequestEventKind',
  })
  kind: PlatformRequestEventKind;

  @ApiProperty({ type: String, format: 'date-time' })
  at: Date;

  static fromEntity(event: PlatformRequestEvent): PlatformRequestEventDto {
    return Object.assign(new PlatformRequestEventDto(), {
      id: event.id,
      kind: event.kind,
      at: event.at,
    });
  }
}
