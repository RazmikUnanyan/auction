-- Facebook module: daily cap on group posts across all groups.
ALTER TABLE "FbAccount" ADD COLUMN "maxPostsPerDay" INTEGER NOT NULL DEFAULT 20;
