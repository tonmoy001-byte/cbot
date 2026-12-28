import { createWidgetStore, type WidgetStore } from "./surfaces";
// In-memory until DB phase: widget conversations reset on restart (documented).
const g = globalThis as unknown as { __cbotWidget?: WidgetStore };
export const widgetStore = (): WidgetStore => (g.__cbotWidget ??= createWidgetStore());
export const setWidgetStore = (s: WidgetStore) => { g.__cbotWidget = s; };
