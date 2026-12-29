-- The AI of the team bot: records and a link under an answer, the rest of a request, the last opened card.
ALTER TYPE "AssistantRequestStatus" ADD VALUE 'REPLACED';

ALTER TABLE "AssistantRequest" ADD COLUMN "records" JSONB, ADD COLUMN "link" JSONB;

ALTER TABLE "AssistantAction" ADD COLUMN "rest" VARCHAR(100);

ALTER TABLE "TelegramLink" ADD COLUMN "openedCardId" TEXT, ADD COLUMN "openedDay" VARCHAR(10);
