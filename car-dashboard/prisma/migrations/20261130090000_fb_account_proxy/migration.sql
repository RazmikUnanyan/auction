-- Per-account exit IP (proxy) and fixed browser parameters for the server bot.
ALTER TABLE "FbAccount" ADD COLUMN "proxyEnc" TEXT;
ALTER TABLE "FbAccount" ADD COLUMN "proxyLabel" TEXT;
ALTER TABLE "FbAccount" ADD COLUMN "browserProfile" JSONB;
