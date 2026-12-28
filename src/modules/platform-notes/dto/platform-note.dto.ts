import { ApiProperty } from '@nestjs/swagger';
import { PlatformNoteView } from '../interfaces/platform-note-view.interface.js';

export class PlatformNoteDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  brandId: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  userId: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  requestId: string | null;

  @ApiProperty()
  text: string;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  followUpOn: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'When the administrator returned to the question',
  })
  followedAt: Date | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  authorId: string | null;

  @ApiProperty({ type: String, nullable: true })
  authorName: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt: Date;

  static fromEntity(note: PlatformNoteView): PlatformNoteDto {
    return Object.assign(new PlatformNoteDto(), {
      id: note.id,
      brandId: note.brandId,
      userId: note.userId,
      requestId: note.requestId,
      text: note.text,
      followUpOn: note.followUpOn?.toISOString().slice(0, 10) ?? null,
      followedAt: note.followedAt,
      authorId: note.authorId,
      authorName: note.authorName,
      createdAt: note.createdAt,
      updatedAt: note.updatedAt,
    });
  }
}
