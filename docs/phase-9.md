# Phase 9 — Database + real auth (gated)

Prisma PostgreSQL schema (41 models: user/session/workspace/membership/
product/conversation/message/order/ledger/channel/api/webhook + rest),
offline initial migration SQL, repository layer with demo fallback when
DATABASE_URL absent, email/password auth (bcrypt, hashed opaque session
cookie, RBAC OWNER/ADMIN/AGENT/VIEWER, workspace isolation), platform
admin endpoint guarded ADMIN+ when DB connected, Messenger turns persist
conversation/messages/ledger/order when DB present, channel tokens
AES-256-GCM encrypted at rest (CHANNEL_ENCRYPTION_KEY), /api/db/health,
login/register UI switches by mode. No DB credentials in code; owner
steps in docs/database-setup.md. Queue/worker still pending.
