import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import { createTestApp, resetDb } from "../helpers.js";

const spec = parseYaml(readFileSync(fileURLToPath(new URL("../../../../docs/openapi.yaml", import.meta.url)), "utf8")) as {
  paths: Record<string, Record<string, { operationId?: string; responses?: object }>>;
};

const METHODS = ["get", "post", "patch", "put", "delete"];

/** Spec side: "METHOD /path" as written in docs/openapi.yaml (paths are relative to /v1, except ops endpoints). */
function documentedRoutes(): Set<string> {
  const out = new Set<string>();
  for (const [path, ops] of Object.entries(spec.paths)) {
    for (const m of Object.keys(ops)) if (METHODS.includes(m)) out.add(`${m.toUpperCase()} ${path}`);
  }
  return out;
}

/** Server side: strip the /v1 prefix and convert :param to {param}, so both sides use the same form. */
const toSpecForm = (method: string, url: string) => `${method} ${url.replace(/^\/v1(?=\/)/, "").replace(/:(\w+)/g, "{$1}")}`;

describe("OpenAPI contract", () => {
  it("documents exactly the routes the app serves", async () => {
    const served = new Set<string>();
    const t = await createTestApp({}, {
      onRoute: (method, url) => {
        if (url === "/metrics") return; // operational, not part of the public contract
        if (method === "OPTIONS") return; // CORS preflight, added by the cors plugin
        served.add(toSpecForm(method, url));
      },
    });
    try {
      const documented = documentedRoutes();
      const undocumented = [...served].filter((r) => !documented.has(r));
      const unimplemented = [...documented].filter((r) => !served.has(r));
      expect({ undocumented, unimplemented }).toEqual({ undocumented: [], unimplemented: [] });
    } finally {
      await resetDb(t.db);
      await t.close();
    }
  });

  it("gives every operation a unique operationId and at least one response", () => {
    const ids = new Set<string>();
    for (const ops of Object.values(spec.paths)) {
      for (const [method, op] of Object.entries(ops)) {
        if (!METHODS.includes(method)) continue;
        expect(op.operationId, `${method} is missing operationId`).toBeTruthy();
        expect(Object.keys(op.responses ?? {}).length, `${op.operationId} has no responses`).toBeGreaterThan(0);
        expect(ids.has(op.operationId!), `duplicate operationId ${op.operationId}`).toBe(false);
        ids.add(op.operationId!);
      }
    }
  });
});
