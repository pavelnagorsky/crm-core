import { ApiProperty } from '@nestjs/swagger';
import { PlatformAttentionReason } from '@prisma/client';
import { PlatformBusinessDto } from '../../platform-businesses/dto/platform-business.dto.js';
import { PlatformOpenPaymentDto } from '../../platform-businesses/dto/platform-open-payment.dto.js';
import { URGENT_REASONS } from '../constants/attention.constants.js';
import { AttentionExtras } from '../interfaces/attention-extras.interface.js';
import { AttentionLine } from '../interfaces/attention-line.interface.js';
import { AttentionNoteDto } from './attention-note.dto.js';
import { AttentionUserDto } from './attention-user.dto.js';
import { LastContactDto } from './last-contact.dto.js';
import { WaitingRequestDto } from './waiting-request.dto.js';

export class PlatformAttentionItemDto {
  @ApiProperty({
    format: 'uuid',
    description:
      'Id of the business, the person or the request when nobody is known',
  })
  subjectId: string;

  @ApiProperty({
    enum: PlatformAttentionReason,
    enumName: 'PlatformAttentionReason',
  })
  reason: PlatformAttentionReason;

  @ApiProperty({ description: 'Goes back when the reason is put off' })
  marker: string;

  @ApiProperty({
    enum: PlatformAttentionReason,
    enumName: 'PlatformAttentionReason',
    isArray: true,
    description: 'Other reasons of the same business',
  })
  also: PlatformAttentionReason[];

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'The date of the case: a request, the end of access, a day',
  })
  dueAt: Date;

  @ApiProperty({ type: () => PlatformBusinessDto, nullable: true })
  business: PlatformBusinessDto | null;

  @ApiProperty({ type: () => AttentionUserDto, nullable: true })
  user: AttentionUserDto | null;

  @ApiProperty({
    type: () => PlatformOpenPaymentDto,
    nullable: true,
    description: 'The payment request of the reason',
  })
  payment: PlatformOpenPaymentDto | null;

  @ApiProperty({
    type: () => WaitingRequestDto,
    nullable: true,
    description:
      'The request that waits, or the one the promise of FOLLOW_UP is about',
  })
  request: WaitingRequestDto | null;

  @ApiProperty({
    type: () => AttentionNoteDto,
    nullable: true,
    description: 'The note with the promise, for FOLLOW_UP',
  })
  note: AttentionNoteDto | null;

  @ApiProperty({
    type: () => LastContactDto,
    nullable: true,
    description:
      'The last note or answer, in the requests of the subject as well',
  })
  lastContact: LastContactDto | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'When the last reminder about this end of access went out',
  })
  noticeSentAt: Date | null;

  @ApiProperty({ description: 'False: it is to be done or closed' })
  canSnooze: boolean;

  static fromLine(
    line: AttentionLine,
    { lastContacts, noticesSentAt }: AttentionExtras,
  ): PlatformAttentionItemDto {
    return Object.assign(new PlatformAttentionItemDto(), {
      subjectId: line.subjectId,
      reason: line.reason,
      marker: line.marker,
      also: line.also,
      dueAt: line.dueAt,
      business: line.business && PlatformBusinessDto.fromRow(line.business),
      user: line.user && {
        id: line.user.id,
        name: line.user.name,
        email: line.user.email,
        phone: line.user.phone,
        createdAt: line.user.createdAt,
      },
      payment: line.payment
        ? PlatformOpenPaymentDto.fromPayment(line.payment)
        : null,
      request: line.request
        ? WaitingRequestDto.fromRequest(line.request)
        : null,
      note: line.note ? AttentionNoteDto.fromNote(line.note) : null,
      lastContact: lastContacts.get(line.subjectId) ?? null,
      noticeSentAt: noticesSentAt.get(line.subjectId) ?? null,
      canSnooze: !URGENT_REASONS.has(line.reason),
    });
  }
}
