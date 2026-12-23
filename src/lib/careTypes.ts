/**
 * The six care types: five from ADR-0085, and indoor sowing for Seeds (ADR-0090). This module has no imports, so `next.config.ts` can reach it
 * through `workspaceRoutes.ts` without loading the whole workspace model.
 */
export const careEventTypes = ["watering", "fertilizing", "planting", "pruning", "pest-treatment", "sowing"] as const;
export type CareEventType = (typeof careEventTypes)[number];
