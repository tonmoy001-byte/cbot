-- Brain fields that have no dedicated column yet (aliases, slug, keywords, eta...).
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "meta" JSONB;
ALTER TABLE "KnowledgeEntry" ADD COLUMN IF NOT EXISTS "meta" JSONB;
ALTER TABLE "SavedReply" ADD COLUMN IF NOT EXISTS "meta" JSONB;
ALTER TABLE "DeliveryRule" ADD COLUMN IF NOT EXISTS "meta" JSONB;
ALTER TABLE "Offer" ADD COLUMN IF NOT EXISTS "meta" JSONB;
