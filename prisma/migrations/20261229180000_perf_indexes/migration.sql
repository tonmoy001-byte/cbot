CREATE INDEX IF NOT EXISTS "Message_conversationId_createdAt_idx" ON "Message"("conversationId", "createdAt");
CREATE INDEX IF NOT EXISTS "Category_workspaceId_idx" ON "Category"("workspaceId");
CREATE INDEX IF NOT EXISTS "Product_workspaceId_active_idx" ON "Product"("workspaceId", "active");
CREATE INDEX IF NOT EXISTS "Order_workspaceId_createdAt_idx" ON "Order"("workspaceId", "createdAt");
CREATE INDEX IF NOT EXISTS "Conversation_workspaceId_updatedAt_idx" ON "Conversation"("workspaceId", "updatedAt");
