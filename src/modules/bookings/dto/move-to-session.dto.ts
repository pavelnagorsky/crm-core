import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsUUID } from 'class-validator';
import { ExpectedVersionField } from '../../../shared/decorators/expected-version-field.decorator.js';

export class MoveToSessionDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    description: 'Another session of the same service',
  })
  @IsUUID()
  groupSessionId: string;

  @ApiProperty({
    type: Boolean,
    required: false,
    default: false,
    description:
      'Over the seats of the session, confirmed by the person after 409 GROUP_SESSION_FULL',
  })
  @IsOptional()
  @IsBoolean()
  allowOverbook?: boolean;

  @ExpectedVersionField()
  expectedVersion: number;
}
