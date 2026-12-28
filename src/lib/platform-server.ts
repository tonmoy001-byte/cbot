import { createPlatformStore, type PlatformStore } from "./platform";
// In-memory demo store until DB/auth phase; resets on restart.
const g = globalThis as unknown as { __cbotPlatform?: PlatformStore };
export const platformStore = (): PlatformStore => (g.__cbotPlatform ??= createPlatformStore());
