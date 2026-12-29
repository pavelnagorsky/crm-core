-- What the person may see, as of the last check of their opened cards: numbers of clients leave the chat with the access.
ALTER TABLE "TelegramLink" ADD COLUMN "accessHash" VARCHAR(64);
