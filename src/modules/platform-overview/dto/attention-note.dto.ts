import { ApiProperty } from '@nestjs/swagger';
import { PlatformNote } from '@prisma/client';

export class AttentionNoteDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  text: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;

  static fromNote(note: PlatformNote): AttentionNoteDto {
    return Object.assign(new AttentionNoteDto(), {
      id: note.id,
      text: note.text,
      createdAt: note.createdAt,
    });
  }
}
