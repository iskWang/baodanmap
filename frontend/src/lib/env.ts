/// <reference types="vite/client" />
import { z } from "zod";

const envSchema = z.object({
  VITE_API_BASE_URL: z.string().trim().pipe(z.literal("").or(z.string().url())).default(""),
});

export type AppEnv = z.infer<typeof envSchema>;

export function parseEnv(raw: Readonly<Record<string, unknown>>): AppEnv {
  return envSchema.parse(raw);
}

export const env: AppEnv = parseEnv(import.meta.env);
