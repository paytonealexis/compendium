import { GraphBuildError } from "./types.js";

export interface ServiceAccount {
  client_email: string;
  private_key: string;
}

/** Escape raw newlines that sit inside JSON strings, leaving pretty-printed whitespace alone. */
export function escapeNewlinesInsideStrings(raw: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  for (const char of raw) {
    if (!inString) {
      if (char === '"') inString = true;
      out += char;
      continue;
    }
    if (escaped) {
      out += char;
      escaped = false;
      continue;
    }
    if (char === "\\") {
      out += char;
      escaped = true;
      continue;
    }
    if (char === '"') {
      inString = false;
      out += char;
      continue;
    }
    if (char === "\n") {
      out += "\\n";
      continue;
    }
    if (char === "\r") continue;
    out += char;
  }
  return out;
}

function asAccount(value: unknown): ServiceAccount {
  if (!value || typeof value !== "object") {
    throw new GraphBuildError(500, "GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON");
  }
  const record = value as { client_email?: unknown; private_key?: unknown };
  if (typeof record.client_email !== "string" || typeof record.private_key !== "string") {
    throw new GraphBuildError(500, "GOOGLE_SERVICE_ACCOUNT_JSON is missing client_email or private_key");
  }
  let privateKey = record.private_key;
  if (!privateKey.includes("\n")) privateKey = privateKey.replace(/\\n/g, "\n");
  privateKey = privateKey.replace(/\r\n/g, "\n");
  return { client_email: record.client_email, private_key: privateKey };
}

export function parseServiceAccount(raw: string | undefined): ServiceAccount {
  const text = raw?.trim().replace(/^\uFEFF/, "");
  if (!text) throw new GraphBuildError(500, "GOOGLE_SERVICE_ACCOUNT_JSON is not set");
  const candidates = [text, escapeNewlinesInsideStrings(text)];
  let parsed: unknown;
  let ok = false;
  for (const candidate of candidates) {
    try {
      parsed = JSON.parse(candidate);
      ok = true;
      break;
    } catch {
      ok = false;
    }
  }
  if (!ok) throw new GraphBuildError(500, "GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON");
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(escapeNewlinesInsideStrings(parsed));
    } catch {
      throw new GraphBuildError(500, "GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON");
    }
  }
  return asAccount(parsed);
}
