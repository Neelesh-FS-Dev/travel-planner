import { useColorScheme } from "react-native";
import { colors, motion, radius, space, touchTargetMin, type, type Scheme } from "./tokens";

export type Palette = (typeof colors)["light"];

export interface Theme {
  scheme: Scheme;
  color: Palette;
  space: typeof space;
  radius: typeof radius;
  type: typeof type;
  motion: typeof motion;
  touchTargetMin: number;
}

export function buildTheme(scheme: Scheme): Theme {
  return { scheme, color: colors[scheme], space, radius, type, motion, touchTargetMin };
}

export function useTheme(): Theme {
  const scheme: Scheme = useColorScheme() === "dark" ? "dark" : "light";
  return buildTheme(scheme);
}

export { colors, space, radius, type, motion, touchTargetMin };
