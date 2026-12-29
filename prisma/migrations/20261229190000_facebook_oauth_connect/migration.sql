ALTER TABLE "Channel" ADD COLUMN IF NOT EXISTS "displayName" TEXT;
ALTER TABLE "Channel" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'connected';
ALTER TABLE "Channel" ADD COLUMN IF NOT EXISTS "scopes" JSONB;
ALTER TABLE "Channel" ADD COLUMN IF NOT EXISTS "connectedAt" TIMESTAMP(3);
ALTER TABLE "Channel" ADD COLUMN IF NOT EXISTS "disconnectedAt" TIMESTAMP(3);
CREATE TABLE IF NOT EXISTS "OAuthState" (
  "id" TEXT NOT NULL,
  "stateHash" TEXT NOT NULL,
  "selectionHash" TEXT,
  "workspaceId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "pendingPagesEncrypted" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OAuthState_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "OAuthState_stateHash_key" ON "OAuthState"("stateHash");
CREATE UNIQUE INDEX IF NOT EXISTS "OAuthState_selectionHash_key" ON "OAuthState"("selectionHash");
CREATE INDEX IF NOT EXISTS "OAuthState_workspaceId_expiresAt_idx" ON "OAuthState"("workspaceId", "expiresAt");
-- One connected Messenger Page -> one workspace (DB-level backstop).
CREATE UNIQUE INDEX IF NOT EXISTS "Channel_connected_messenger_page_key"
  ON "Channel"("externalId") WHERE "type" = 'MESSENGER' AND "status" = 'connected';
