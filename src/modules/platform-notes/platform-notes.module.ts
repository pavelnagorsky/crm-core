import { Module } from '@nestjs/common';
import { UserDirectoryModule } from '../user/directory/user-directory.module.js';
import { PlatformNotesController } from './controllers/platform-notes.controller.js';
import { PlatformNotesFacade } from './services/platform-notes.facade.js';
import { PlatformNotesService } from './services/platform-notes.service.js';

@Module({
  imports: [UserDirectoryModule],
  controllers: [PlatformNotesController],
  providers: [PlatformNotesService, PlatformNotesFacade],
  exports: [PlatformNotesFacade],
})
export class PlatformNotesModule {}
