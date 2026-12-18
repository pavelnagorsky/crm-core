-- Words for people and resources of a location (docs/resources-rental-tech.md, 1). Null: by the business type.

-- CreateEnum
CREATE TYPE "PersonTerm" AS ENUM ('MASTER', 'BARBER', 'SPECIALIST', 'TRAINER', 'INSTRUCTOR', 'TEACHER', 'DOCTOR', 'PHOTOGRAPHER');

-- CreateEnum
CREATE TYPE "ResourceTerm" AS ENUM ('CABINET', 'TABLE', 'ROOM', 'HALL', 'CABIN', 'COURT', 'FIELD', 'LANE', 'BOX', 'POST', 'SAUNA', 'SEAT');

-- AlterTable
ALTER TABLE "Location" ADD COLUMN "personTerm" "PersonTerm",
ADD COLUMN "resourceTerm" "ResourceTerm";
