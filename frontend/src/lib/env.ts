/// <reference types="vite/client" />
import { z } from "zod";

const envSchema = z.object({
  VITE_API_BASE_URL: z.string().url().default("http://localhost:8000"),
  VITE_GOTRUE_URL: z.string().url().default("http://localhost:9999"),
});

export type AppEnv = z.infer<typeof envSchema>;

export function parseEnv(raw: Readonly<Record<string, unknown>>): AppEnv {
  const apiVal = raw["VITE_API_BASE_URL"];
  const gotrueVal = raw["VITE_GOTRUE_URL"];

  return envSchema.parse({
    VITE_API_BASE_URL:
      typeof apiVal === "string" && apiVal.trim() !== ""
        ? apiVal.trim()
        : undefined,
    VITE_GOTRUE_URL:
      typeof gotrueVal === "string" && gotrueVal.trim() !== ""
        ? gotrueVal.trim()
        : undefined,
  });
}

export const env: AppEnv = parseEnv(import.meta.env);
