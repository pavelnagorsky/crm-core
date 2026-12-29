-- The bot of clients: «Опаздываю», and a booking made on the page comes back to the chat it was opened from.
ALTER TYPE "StaffNotificationKind" ADD VALUE 'CLIENT_LATE';

CREATE TABLE "BookingLateness" (
    "bookingId" TEXT NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,
    "minutes" INTEGER NOT NULL,
    "chatId" TEXT,
    "toldAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "timesTold" INTEGER NOT NULL DEFAULT 1,
    "answeredAt" TIMESTAMP(3),
    "answeredByName" VARCHAR(200),

    CONSTRAINT "BookingLateness_pkey" PRIMARY KEY ("bookingId")
);

CREATE TABLE "ClientBotPageCode" (
    "code" VARCHAR(24) NOT NULL,
    "chatId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),

    CONSTRAINT "ClientBotPageCode_pkey" PRIMARY KEY ("code")
);

CREATE INDEX "BookingLateness_chatId_idx" ON "BookingLateness"("chatId");
CREATE INDEX "ClientBotPageCode_chatId_idx" ON "ClientBotPageCode"("chatId");
CREATE INDEX "ClientBotPageCode_expiresAt_idx" ON "ClientBotPageCode"("expiresAt");

ALTER TABLE "BookingLateness" ADD CONSTRAINT "BookingLateness_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BookingLateness" ADD CONSTRAINT "BookingLateness_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "ClientBotChat"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ClientBotPageCode" ADD CONSTRAINT "ClientBotPageCode_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "ClientBotChat"("id") ON DELETE CASCADE ON UPDATE CASCADE;
