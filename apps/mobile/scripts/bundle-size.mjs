// Exports the iOS bundle and fails when the Hermes bundle exceeds the budget.
// Usage: node scripts/bundle-size.mjs [budgetMB]   (default 8)
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const budgetMB = Number(process.argv[2] ?? process.env.BUNDLE_BUDGET_MB ?? 8);
const out = mkdtempSync(join(tmpdir(), "tp-bundle-"));
execFileSync("npx", ["expo", "export", "--platform", "ios", "--output-dir", out], { stdio: "inherit" });

const metadata = JSON.parse(readFileSync(join(out, "metadata.json"), "utf8"));
const bundles = Object.values(metadata.fileMetadata ?? {}).flatMap((m) => m.bundle ?? []);
const bundlePath = join(out, bundles[0] ?? "");
const hermes = bundles[0] ? statSync(bundlePath).size : sumJs(out);
const mb = hermes / 1024 / 1024;
console.log(`Hermes bundle: ${mb.toFixed(2)} MB (budget ${budgetMB} MB)`);
if (mb > budgetMB) {
  console.error("Bundle is over budget. Remove or lazy-load a dependency before raising the budget.");
  process.exit(1);
}

function sumJs(dir) {
  let total = 0;
  for (const f of readdirSync(dir, { recursive: true })) {
    const p = join(dir, String(f));
    if (statSync(p).isFile() && /\.(hbc|js)$/.test(p)) total += statSync(p).size;
  }
  return total;
}
