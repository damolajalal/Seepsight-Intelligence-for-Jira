import { env } from "cloudflare:workers";
import { beforeAll } from "vitest";

beforeAll(async () => {
  const testEnv = env as typeof env & { TEST_SCHEMA: string };
  await testEnv.DB.exec(testEnv.TEST_SCHEMA);
});
