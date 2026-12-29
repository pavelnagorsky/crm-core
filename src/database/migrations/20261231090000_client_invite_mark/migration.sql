-- «Уже позвали» and «Не звать месяц» of the team bot: one mark a client, for the whole team.
CREATE TYPE "ClientInviteMarkKind" AS ENUM ('INVITED', 'PAUSED');

CREATE TABLE "ClientInviteMark" (
    "clientId" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "kind" "ClientInviteMarkKind" NOT NULL,
    "hiddenUntil" TIMESTAMP(3) NOT NULL,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClientInviteMark_pkey" PRIMARY KEY ("clientId")
);

CREATE INDEX "ClientInviteMark_brandId_hiddenUntil_idx" ON "ClientInviteMark"("brandId", "hiddenUntil");
CREATE INDEX "ClientInviteMark_hiddenUntil_idx" ON "ClientInviteMark"("hiddenUntil");
CREATE INDEX "ClientInviteMark_userId_idx" ON "ClientInviteMark"("userId");

ALTER TABLE "ClientInviteMark" ADD CONSTRAINT "ClientInviteMark_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClientInviteMark" ADD CONSTRAINT "ClientInviteMark_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClientInviteMark" ADD CONSTRAINT "ClientInviteMark_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
