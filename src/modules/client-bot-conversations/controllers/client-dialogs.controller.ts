import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UploadedFile,
} from '@nestjs/common';
import {
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Write } from '../../access/utils/permission.js';
import { auditActorFromToken } from '../../audit/utils/audit-actor-from-token.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { ClientDialogMessagesRequestDto } from '../dto/client-dialog-messages-request.dto.js';
import { ClientDialogMessagesDto } from '../dto/client-dialog-messages.dto.js';
import { ReplyPhoto } from '../decorators/reply-photo.decorator.js';
import { ClientDialogPhotoDto } from '../dto/client-dialog-photo.dto.js';
import { ClientDialogPhotoIdDto } from '../dto/client-dialog-photo-id.dto.js';
import { ClientDialogSearchRequestDto } from '../dto/client-dialog-search-request.dto.js';
import { ClientDialogSearchResponseDto } from '../dto/client-dialog-search-response.dto.js';
import { ClientDialogsSummaryDto } from '../dto/client-dialogs-summary.dto.js';
import { ClientDialogDto } from '../dto/client-dialog.dto.js';
import { ClientDialogListItemDto } from '../dto/client-dialog-list-item.dto.js';
import { LinkClientDialogDto } from '../dto/link-client-dialog.dto.js';
import { MuteClientDto } from '../dto/mute-client.dto.js';
import { ReplyClientDialogDto } from '../dto/reply-client-dialog.dto.js';
import { ClientDialogs } from '../services/client-dialogs.service.js';
import { ClientPeople } from '../services/client-people.service.js';
import { StaffConversations } from '../services/staff-conversations.service.js';

/** «Диалоги»: chats of the bot of the business for whoever leads all bookings of a location. */
@ApiTags('Client dialogs')
@Controller('locations/:locationId/client-dialogs')
@Permissions(Write(Claim.BOOKING))
@ApiNotFoundResponse({ description: 'CLIENT_DIALOG_NOT_FOUND' })
export class ClientDialogsController {
  constructor(
    private readonly dialogs: ClientDialogs,
    private readonly staff: StaffConversations,
    private readonly people: ClientPeople,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary:
      'Chats: those who wait for an answer first, then by the last message',
  })
  @ApiOkResponse({ type: ApiResponse(ClientDialogSearchResponseDto) })
  async search(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @TokenPayload() user: TokenPayloadDto,
    @Query() dto: ClientDialogSearchRequestDto,
  ): Promise<BaseResponseDto<ClientDialogSearchResponseDto>> {
    const { items, totalItems } = await this.dialogs.search(locationId, dto);
    return BaseResponseDto.success(
      new ClientDialogSearchResponseDto(
        items.map((item) => ClientDialogListItemDto.from(item, user.sub)),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @Get('summary')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'The bot of the business and how many clients wait',
  })
  @ApiOkResponse({ type: ApiResponse(ClientDialogsSummaryDto) })
  async summary(
    @Param('locationId', ParseUUIDPipe) locationId: string,
  ): Promise<BaseResponseDto<ClientDialogsSummaryDto>> {
    return BaseResponseDto.success(await this.dialogs.summary(locationId));
  }

  @Get(':chatId')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'One chat: the person and who talks to them' })
  @ApiOkResponse({ type: ApiResponse(ClientDialogDto) })
  async find(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('chatId', ParseUUIDPipe) chatId: string,
    @TokenPayload() user: TokenPayloadDto,
  ): Promise<BaseResponseDto<ClientDialogDto>> {
    return this.answer(locationId, chatId, user);
  }

  @Get(':chatId/messages')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Messages from new to old, 50 at once' })
  @ApiOkResponse({ type: ApiResponse(ClientDialogMessagesDto) })
  async messages(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('chatId', ParseUUIDPipe) chatId: string,
    @TokenPayload() user: TokenPayloadDto,
    @Query() { before }: ClientDialogMessagesRequestDto,
  ): Promise<BaseResponseDto<ClientDialogMessagesDto>> {
    return BaseResponseDto.success(
      ClientDialogMessagesDto.from(
        await this.dialogs.messages(locationId, chatId, before),
        user.sub,
      ),
    );
  }

  @Get(':chatId/photos/:id')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'A photo of the talk, by the id of its message' })
  @ApiOkResponse({ type: ApiResponse(ClientDialogPhotoDto) })
  async photo(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('chatId', ParseUUIDPipe) chatId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<BaseResponseDto<ClientDialogPhotoDto>> {
    return BaseResponseDto.success({
      url: await this.dialogs.photoUrl(locationId, chatId, id),
    });
  }

  @Post(':chatId/photos')
  @HttpCode(HttpStatus.OK)
  @ReplyPhoto()
  @ApiOperation({ summary: 'A picture for an answer, JPEG up to 5 MB' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiOkResponse({ type: ApiResponse(ClientDialogPhotoIdDto) })
  @ApiPayloadTooLargeResponse({
    description: 'FILE_TOO_LARGE with `{ maxMb }`',
  })
  @ApiUnprocessableEntityResponse({ description: 'FILE_INVALID_TYPE' })
  async savePhoto(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('chatId', ParseUUIDPipe) chatId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ): Promise<BaseResponseDto<ClientDialogPhotoIdDto>> {
    return BaseResponseDto.success({
      photoId: await this.dialogs.savePhoto(locationId, chatId, file?.buffer),
    });
  }

  @Post(':chatId/reply')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Answer the client',
    description: 'The bot is silent then, until the talk ends.',
  })
  @ApiOkResponse({ type: ApiResponse(ClientDialogDto) })
  @ApiConflictResponse({
    description:
      'CLIENT_DIALOG_TAKEN with `{ by }`, CLIENT_DIALOG_MUTED, CLIENT_DIALOG_UNREACHABLE',
  })
  async reply(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('chatId', ParseUUIDPipe) chatId: string,
    @TokenPayload() user: TokenPayloadDto,
    @Body()
    { lines, photoId, takeOver, idempotencyKey }: ReplyClientDialogDto,
  ): Promise<BaseResponseDto<ClientDialogDto>> {
    const { chat } = await this.dialogs.find(locationId, chatId);
    await this.staff.reply(chat, {
      userId: user.sub,
      lines: lines.map(({ spans }) => spans),
      photoKey: photoId && this.dialogs.photoKeyOf(chat, photoId),
      takeOver,
      locationId,
      externalId: idempotencyKey,
    });
    return this.answer(locationId, chatId, user);
  }

  @Post(':chatId/release')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '«Вернуть боту»' })
  @ApiOkResponse({ type: ApiResponse(ClientDialogDto) })
  @ApiConflictResponse({ description: 'CLIENT_DIALOG_TAKEN with `{ by }`' })
  async release(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('chatId', ParseUUIDPipe) chatId: string,
    @TokenPayload() user: TokenPayloadDto,
  ): Promise<BaseResponseDto<ClientDialogDto>> {
    const { conversation } = await this.dialogs.find(locationId, chatId);
    if (conversation) await this.staff.release(conversation.row, user.sub);
    return this.answer(locationId, chatId, user);
  }

  @Post(':chatId/close')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '«Закрыть вопрос»' })
  @ApiOkResponse({ type: ApiResponse(ClientDialogDto) })
  @ApiConflictResponse({ description: 'CLIENT_DIALOG_TAKEN with `{ by }`' })
  async close(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('chatId', ParseUUIDPipe) chatId: string,
    @TokenPayload() user: TokenPayloadDto,
  ): Promise<BaseResponseDto<ClientDialogDto>> {
    const { conversation } = await this.dialogs.find(locationId, chatId);
    if (conversation) await this.staff.close(conversation.row, user.sub);
    return this.answer(locationId, chatId, user);
  }

  @Put(':chatId/mute')
  @ApiOperation({ summary: '«Не отвечать этому человеку» and back' })
  @ApiOkResponse({ type: ApiResponse(ClientDialogDto) })
  async mute(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('chatId', ParseUUIDPipe) chatId: string,
    @TokenPayload() user: TokenPayloadDto,
    @Body() { muted }: MuteClientDto,
  ): Promise<BaseResponseDto<ClientDialogDto>> {
    const { chat } = await this.dialogs.find(locationId, chatId);
    await this.people.mute(chat, muted, auditActorFromToken(user, locationId));
    return this.answer(locationId, chatId, user);
  }

  @Put(':chatId/client')
  @ApiOperation({ summary: '«Привязать к клиенту», null - untie' })
  @ApiOkResponse({ type: ApiResponse(ClientDialogDto) })
  @ApiConflictResponse({ description: 'CLIENT_DIALOG_NO_PHONE' })
  async link(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('chatId', ParseUUIDPipe) chatId: string,
    @TokenPayload() user: TokenPayloadDto,
    @Body() { clientId }: LinkClientDialogDto,
  ): Promise<BaseResponseDto<ClientDialogDto>> {
    const { chat } = await this.dialogs.find(locationId, chatId);
    await this.people.link(
      chat,
      clientId,
      auditActorFromToken(user, locationId),
    );
    return this.answer(locationId, chatId, user);
  }

  private async answer(
    locationId: string,
    chatId: string,
    { sub }: TokenPayloadDto,
  ): Promise<BaseResponseDto<ClientDialogDto>> {
    return BaseResponseDto.success(
      ClientDialogDto.fromDetails(
        await this.dialogs.find(locationId, chatId),
        sub,
      ),
    );
  }
}
