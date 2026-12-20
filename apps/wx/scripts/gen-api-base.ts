import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const envFiles = [".env.local", ".env"];
const fallback = "http://localhost:8789";

function readEnvValue(key: string): string | null {
  for (const file of envFiles) {
    const path = resolve(root, file);
    if (!existsSync(path)) continue;
    const lines = readFileSync(path, "utf8").split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.length === 0 || trimmed.startsWith("#")) continue;
      const index = trimmed.indexOf("=");
      if (index === -1) continue;
      if (trimmed.slice(0, index).trim() !== key) continue;
      const value = trimmed
        .slice(index + 1)
        .trim()
        .replace(/^["']|["']$/g, "");
      if (value.length > 0) return value;
    }
  }
  return null;
}

function resolveBase(): string {
  const raw = process.env.WX_API_BASE ?? readEnvValue("WX_API_BASE") ?? fallback;
  const value = raw.trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^/\s]+/.test(value)) {
    throw new Error(`WX_API_BASE must be an http(s) URL, got ${JSON.stringify(raw)}`);
  }
  return value;
}

const target = resolve(root, "src/utils/api-base.generated.ts");
const content = `export const API_BASE = ${JSON.stringify(resolveBase())};\n`;
writeFileSync(target, content);
