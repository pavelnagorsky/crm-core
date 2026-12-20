-- The last change of a class came from an edit of its whole series: its participants get one message about the series.
ALTER TABLE "GroupSession" ADD COLUMN "changedWithSeries" BOOLEAN NOT NULL DEFAULT false;
