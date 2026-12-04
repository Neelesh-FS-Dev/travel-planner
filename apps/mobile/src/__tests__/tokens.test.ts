import { colors } from "../theme/tokens";

// Mirrors the contrast check in design/tokens.json. Keeps the app's palette honest.
function luminance(hex: string) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const ratio = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe("design tokens meet WCAG AA", () => {
  for (const scheme of ["light", "dark"] as const) {
    const c = colors[scheme];
    it(`${scheme}: body text on canvas is at least 4.5:1`, () => {
      expect(ratio(c["text.primary"], c["bg.canvas"])).toBeGreaterThanOrEqual(4.5);
      expect(ratio(c["text.secondary"], c["bg.canvas"])).toBeGreaterThanOrEqual(4.5);
    });
    it(`${scheme}: text on accent and status colours are at least 4.5:1`, () => {
      expect(ratio(c["text.onAccent"], c["accent.default"])).toBeGreaterThanOrEqual(4.5);
      expect(ratio(c["status.danger"], c["bg.canvas"])).toBeGreaterThanOrEqual(4.5);
    });
  }
});
