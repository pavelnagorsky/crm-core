import { ApiProperty } from '@nestjs/swagger';
import { AnswerLink } from '../interfaces/answer-link.interface.js';

export class AnswerLinkDto implements AnswerLink {
  @ApiProperty({ type: String })
  label: string;

  @ApiProperty({ type: String })
  url: string;
}
