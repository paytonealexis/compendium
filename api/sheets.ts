import { GoogleAuth, type JWTInput } from "google-auth-library";
import { buildNeighborhood, rowsFromValues } from "../src/graph/build";
import { GraphBuildError, type GraphResponse, type SheetTables } from "../src/graph/types";

const DATABASE_ID = "1wpHe7lKXh7AlVlk_Q7rSL8EnOYhWJpb9o4xQRl6YbgU";
const CONNECTIONS_ID = "1ZyZXxxANwRb8nVjxGoQdEJkDzyrZXRZXEa7gVQLcPyY";
const READONLY_SCOPE = "https://www.googleapis.com/auth/spreadsheets.readonly";
const CACHE_MS = 5 * 60 * 1000;

let cached: { at: number; tables: SheetTables } | null = null;
let pending: Promise<SheetTables> | null = null;

function credentialsFromEnv(): JWTInput {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) {
    throw new GraphBuildError(500, "GOOGLE_SERVICE_ACCOUNT_JSON is not set");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new GraphBuildError(500, "GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON");
  }
  if (!parsed || typeof parsed !== "object") {
    throw new GraphBuildError(500, "GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON");
  }
  const credentials = parsed as JWTInput;
  if (typeof credentials.client_email !== "string" || typeof credentials.private_key !== "string") {
    throw new GraphBuildError(500, "GOOGLE_SERVICE_ACCOUNT_JSON is missing client_email or private_key");
  }
  if (!credentials.private_key.includes("\n")) {
    credentials.private_key = credentials.private_key.replace(/\\n/g, "\n");
  }
  return credentials;
}

async function accessToken(): Promise<string> {
  const auth = new GoogleAuth({
    credentials: credentialsFromEnv(),
    scopes: [READONLY_SCOPE],
  });
  const token = await auth.getAccessToken();
  if (!token) {
    throw new GraphBuildError(500, "Could not authenticate to Google Sheets");
  }
  return token;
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
