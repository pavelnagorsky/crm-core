import { ApiProperty } from '@nestjs/swagger';
import { ClientInviteMarkKind } from '@prisma/client';
import { IsEnum } from 'class-validator';
import { InviteLocationDto } from './invite-location.dto.js';

export class MarkInviteDto extends InviteLocationDto {
  @ApiProperty({
    enum: ClientInviteMarkKind,
    enumName: 'ClientInviteMarkKind',
    description: 'INVITED hides for 14 days, PAUSED for 30',
  })
  @IsEnum(ClientInviteMarkKind)
  kind: ClientInviteMarkKind;
}
