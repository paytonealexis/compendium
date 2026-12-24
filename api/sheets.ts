import { createSign } from "node:crypto";
import { buildNeighborhood, rowsFromValues } from "../src/graph/build.js";
import { parseServiceAccount } from "../src/graph/service-account.js";
import { GraphBuildError, type GraphResponse, type SheetTables } from "../src/graph/types.js";

const DATABASE_ID = "1wpHe7lKXh7AlVlk_Q7rSL8EnOYhWJpb9o4xQRl6YbgU";
const CONNECTIONS_ID = "1ZyZXxxANwRb8nVjxGoQdEJkDzyrZXRZXEa7gVQLcPyY";
const READONLY_SCOPE = "https://www.googleapis.com/auth/spreadsheets.readonly";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const CACHE_MS = 5 * 60 * 1000;

let cached: { at: number; tables: SheetTables } | null = null;
let pending: Promise<SheetTables> | null = null;

function base64url(value: string | Buffer): string {
  const buffer = Buffer.isBuffer(value) ? value : Buffer.from(value);
  return buffer.toString("base64url");
}

async function accessToken(): Promise<string> {
  const account = parseServiceAccount(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
  const now = Math.floor(Date.now() / 1000);
  const unsigned = [
    base64url(JSON.stringify({ alg: "RS256", typ: "JWT" })),
    base64url(
      JSON.stringify({
        iss: account.client_email,
        scope: READONLY_SCOPE,
        aud: TOKEN_URL,
        iat: now,
        exp: now + 3600,
      }),
    ),
  ].join(".");
  const signer = createSign("RSA-SHA256");
  signer.update(unsigned);
  signer.end();
  let signature: string;
  try {
    signature = signer.sign(account.private_key).toString("base64url");
  } catch (error) {
    console.error(error);
    throw new GraphBuildError(500, "GOOGLE_SERVICE_ACCOUNT_JSON has a private_key that could not be used");
  }
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsigned}.${signature}`,
    }),
  });
  const body = (await response.json().catch(() => null)) as {
    access_token?: string;
    error?: string;
    error_description?: string;
  } | null;
  if (!response.ok || !body?.access_token) {
    const detail = body?.error_description || body?.error || String(response.status);
    throw new GraphBuildError(500, `Could not authenticate to Google Sheets (${detail})`);
  }
  return body.access_token;
}

async function batchGet(spreadsheetId: string, ranges: string[], token: string): Promise<unknown[][][]> {
  const url = new URL(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchGet`);
  for (const range of ranges) url.searchParams.append("ranges", range);
  url.searchParams.set("valueRenderOption", "FORMATTED_VALUE");
  url.searchParams.set("majorDimension", "ROWS");
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    console.error(`sheets batchGet ${spreadsheetId} failed: ${response.status} ${detail.slice(0, 500)}`);
    throw new GraphBuildError(502, `Could not read the compendium sheets (${response.status})`);
  }
  const body = (await response.json()) as { valueRanges?: { values?: unknown[][] }[] };
  return (body.valueRanges ?? []).map((range) => range.values ?? []);
}

async function fetchTables(): Promise<SheetTables> {
  const token = await accessToken();
  const [entities, connections] = await Promise.all([
    batchGet(DATABASE_ID, ["Makers", "Works", "Orgs"], token),
    batchGet(CONNECTIONS_ID, ["edges"], token),
  ]);
  const [makers, works, orgs] = entities.map(rowsFromValues);
  const [edges] = connections.map(rowsFromValues);
  if (makers.length === 0 || works.length === 0 || orgs.length === 0 || edges.length === 0) {
    throw new GraphBuildError(502, "Could not read the compendium sheets");
  }
  return { makers, works, orgs, edges };
}

export function loadTables(): Promise<SheetTables> {
  if (cached && Date.now() - cached.at < CACHE_MS) return Promise.resolve(cached.tables);
  if (!pending) {
    pending = fetchTables()
      .then((tables) => {
        cached = { at: Date.now(), tables };
        pending = null;
        return tables;
      })
      .catch((error: unknown) => {
        pending = null;
        throw error;
      });
  }
  return pending;
}

export async function loadGraph(focus: string | null): Promise<GraphResponse> {
  return buildNeighborhood(await loadTables(), focus);
}
