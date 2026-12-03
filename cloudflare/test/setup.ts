import { env } from "cloudflare:workers";
import { beforeAll } from "vitest";

beforeAll(async () => {
  const testEnv = env as unknown as { DB: D1Database; TEST_SCHEMA: string };
  await testEnv.DB.exec(testEnv.TEST_SCHEMA);
});
