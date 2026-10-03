import { z } from "zod";

const rawEnvironmentSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  DATABASE_URL: z.string().url().optional(),
  REDIS_URL: z.string().url().optional(),
  OBJECT_STORAGE_BUCKET: z.string().min(1).optional(),
  OBJECT_STORAGE_ENDPOINT: z.string().url().optional(),
  GOOGLE_MAPS_API_KEY: z.string().min(1).optional(),
  MAPILLARY_ACCESS_TOKEN: z.string().min(1).optional(),
  SNAPSHOT_TTL_SECONDS: z.coerce.number().int().positive().default(1800),
  MAX_SNAPSHOTS: z.coerce.number().int().positive().default(500),
  MAX_DOWNLOAD_IMAGES: z.coerce.number().int().min(1).max(100).default(10),
});

export type ServerConfig = z.infer<typeof rawEnvironmentSchema>;

export function parseServerConfig(
  environment: NodeJS.ProcessEnv = process.env,
): ServerConfig {
  const parsed = rawEnvironmentSchema.safeParse(environment);
  if (!parsed.success) {
    throw new Error(
      `Invalid server environment: ${parsed.error.issues
        .map((issue) => issue.path.join(".") || "environment")
        .join(", ")}`,
    );
  }

  if (parsed.data.NODE_ENV === "production") {
    const missing = [
      ["DATABASE_URL", parsed.data.DATABASE_URL],
      ["REDIS_URL", parsed.data.REDIS_URL],
      ["OBJECT_STORAGE_BUCKET", parsed.data.OBJECT_STORAGE_BUCKET],
      ["OBJECT_STORAGE_ENDPOINT", parsed.data.OBJECT_STORAGE_ENDPOINT],
    ]
      .filter(([, value]) => !value)
      .map(([name]) => name);
    if (missing.length > 0) {
      throw new Error(
        `Production environment is missing: ${missing.join(", ")}`,
      );
    }
  }

  return parsed.data;
}
