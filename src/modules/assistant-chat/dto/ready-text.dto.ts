import { ApiProperty } from '@nestjs/swagger';
import { ReadyText } from '../interfaces/ready-text.interface.js';

export class ReadyTextDto implements ReadyText {
  @ApiProperty({ type: String })
  label: string;

  @ApiProperty({ type: String, maxLength: 256 })
  text: string;
}
