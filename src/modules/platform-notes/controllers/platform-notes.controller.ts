import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { PlatformAdminGuard } from '../../auth/guards/platform-admin.guard.js';
import { CreatePlatformNoteDto } from '../dto/create-platform-note.dto.js';
import { PlatformNoteDto } from '../dto/platform-note.dto.js';
import { PlatformNotesRequestDto } from '../dto/platform-notes-request.dto.js';
import { PlatformNotesResponseDto } from '../dto/platform-notes-response.dto.js';
import { UpdatePlatformNoteDto } from '../dto/update-platform-note.dto.js';
import { PlatformNotesService } from '../services/platform-notes.service.js';

@ApiTags('Platform notes')
@Controller('admin/platform/notes')
@UseGuards(PlatformAdminGuard)
@Auth()
@ApiForbiddenResponse({ description: 'Only platform administrators' })
export class PlatformNotesController {
  constructor(private readonly notes: PlatformNotesService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Notes about a business, a person or a request',
    description:
      'Pass exactly one of brandId, userId and requestId. The newest first.',
  })
  @ApiOkResponse({ type: ApiResponse(PlatformNotesResponseDto) })
  @ApiBadRequestResponse({ description: 'No subject or more than one' })
  async search(
    @Query() dto: PlatformNotesRequestDto,
  ): Promise<BaseResponseDto<PlatformNotesResponseDto>> {
    const { items, totalItems } = await this.notes.search(dto);
    return BaseResponseDto.success(
      new PlatformNotesResponseDto(
        items.map(PlatformNoteDto.fromEntity),
        dto.page,
        dto.pageSize,
        totalItems,
      ),
    );
  }

  @Post()
  @ApiOperation({
    summary: 'Write a note about a business, a person or a request',
  })
  @ApiCreatedResponse({ type: ApiResponse(PlatformNoteDto) })
  @ApiBadRequestResponse({ description: 'No subject or more than one' })
  @ApiNotFoundResponse({ description: 'The subject is not found' })
  async create(
    @TokenPayload() payload: TokenPayloadDto,
    @Body() dto: CreatePlatformNoteDto,
  ): Promise<BaseResponseDto<PlatformNoteDto>> {
    return BaseResponseDto.success(
      PlatformNoteDto.fromEntity(await this.notes.create(payload.sub, dto)),
    );
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Change a note' })
  @ApiOkResponse({ type: ApiResponse(PlatformNoteDto) })
  @ApiNotFoundResponse({ description: 'Note not found' })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePlatformNoteDto,
  ): Promise<BaseResponseDto<PlatformNoteDto>> {
    return BaseResponseDto.success(
      PlatformNoteDto.fromEntity(await this.notes.update(id, dto)),
    );
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a note' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'Note not found' })
  remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.notes.remove(id);
  }

  @Post(':id/done')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Mark the follow-up of a note as done',
    description: 'A repeat keeps the first moment.',
  })
  @ApiOkResponse({ type: ApiResponse(PlatformNoteDto) })
  @ApiBadRequestResponse({ description: 'The note has no day to return to' })
  @ApiNotFoundResponse({ description: 'Note not found' })
  async done(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<BaseResponseDto<PlatformNoteDto>> {
    return BaseResponseDto.success(
      PlatformNoteDto.fromEntity(await this.notes.done(id)),
    );
  }
}
