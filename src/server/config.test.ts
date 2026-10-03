import { describe, expect, it } from "vitest";
import { parseServerConfig } from "./config-schema";

describe("parseServerConfig", () => {
  it("provides bounded local defaults", () => {
    const config = parseServerConfig({ NODE_ENV: "development" });
    expect(config.SNAPSHOT_TTL_SECONDS).toBe(1800);
    expect(config.MAX_SNAPSHOTS).toBe(500);
    expect(config.MAX_DOWNLOAD_IMAGES).toBe(10);
  });

  it("rejects production without durable service configuration", () => {
    expect(() => parseServerConfig({ NODE_ENV: "production" })).toThrow(
      /DATABASE_URL/,
    );
  });

  it("accepts complete production service configuration", () => {
    expect(
      parseServerConfig({
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://user:password@example.com/db",
        REDIS_URL: "redis://example.com:6379",
        OBJECT_STORAGE_BUCKET: "private-archives",
        OBJECT_STORAGE_ENDPOINT: "https://storage.example.com",
      }).NODE_ENV,
    ).toBe("production");
  });
});
