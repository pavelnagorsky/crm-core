-- AlterTable
ALTER TABLE "ClientBotSettings" ADD COLUMN "logoFileId" TEXT;

-- AddForeignKey
ALTER TABLE "ClientBotSettings" ADD CONSTRAINT "ClientBotSettings_logoFileId_fkey" FOREIGN KEY ("logoFileId") REFERENCES "File"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
