// Single source of truth: design/tokens.json at the repository root.
import tokens from "../../../../design/tokens.json";

export type Scheme = "light" | "dark";
export const colors = tokens.color;
export const space = tokens.space as Record<string, number>;
export const radius = tokens.radius as Record<string, number>;
export const type = tokens.typography.scale as Record<string, { size: number; lineHeight: number; weight: string; letterSpacing?: number }>;
export const motion = tokens.motion.duration as Record<string, number>;
export const touchTargetMin = tokens.touchTarget.min;
