import { afterAll, beforeAll, beforeEach } from "vitest";
import { createTestApp, resetDb, type TestApp } from "../helpers.js";

let shared: TestApp | undefined;

/** One app and one database connection per test file. The database is reset before each test. */
export function useTestApp(): () => TestApp {
  beforeAll(async () => {
    shared = await createTestApp();
  });
  beforeEach(async () => {
    await resetDb(shared!.db);
    shared!.mailer.sent.length = 0;
    await shared!.kv.close();
  });
  afterAll(async () => {
    await shared?.close();
  });
  return () => shared!;
}
