-- P0 welcome sequence + cards. Apply after init migration, owner-run only.
ALTER TABLE "Conversation" ADD COLUMN "welcomeSentAt" TIMESTAMP(3);
ALTER TABLE "SavedReply" ADD COLUMN "shortcut" TEXT;
ALTER TABLE "Order" ADD COLUMN "statusTokenHash" TEXT;
CREATE TABLE "Sequence" (
  "id" TEXT NOT NULL, "workspaceId" TEXT NOT NULL, "name" TEXT NOT NULL,
  "trigger" TEXT NOT NULL DEFAULT 'first-message', "enabled" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Sequence_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "SequenceStep" (
  "id" TEXT NOT NULL, "sequenceId" TEXT NOT NULL, "position" INTEGER NOT NULL,
  "kind" TEXT NOT NULL, "title" TEXT NOT NULL, "body" TEXT NOT NULL,
  "url" TEXT, "productIds" JSONB, "enabled" BOOLEAN NOT NULL DEFAULT true,
  "delayMs" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "SequenceStep_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Sequence_workspaceId_trigger_idx" ON "Sequence"("workspaceId", "trigger");
CREATE INDEX "SequenceStep_sequenceId_position_idx" ON "SequenceStep"("sequenceId", "position");
ALTER TABLE "Sequence" ADD CONSTRAINT "Sequence_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SequenceStep" ADD CONSTRAINT "SequenceStep_sequenceId_fkey"
  FOREIGN KEY ("sequenceId") REFERENCES "Sequence"("id") ON DELETE CASCADE ON UPDATE CASCADE;
