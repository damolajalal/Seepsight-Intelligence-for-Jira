import { env } from "cloudflare:workers";
import { beforeAll } from "vitest";

beforeAll(async () => {
  const testEnv = env as unknown as { DB: D1Database; TEST_SCHEMA: string };
  const statements = testEnv.TEST_SCHEMA
    .split(";")
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0 && !/^PRAGMA\\b/i.test(statement));

  for (const statement of statements) {
    await testEnv.DB.prepare(statement).run();
  }
});
