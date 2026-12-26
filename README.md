# compendium

A force-directed graph of culture connections. Makers, works, and orgs are nodes. Verified influence and admiration are edges. This step opens on one node and its neighbors.

The page defaults to Priya Kambli (`Q108301335`). Another node is `/?focus=<id>`. Search and the random button use `GET /api/search`.

## Local

```bash
npm install
npm run dev
```

Open the URL Vite prints. Local dev serves `fixtures/tables.json` and does not need Google credentials. `fixtures/graph.json` is the default `/api/graph` payload (Priya plus her 16 verified neighbors, with each node's full verified `totalDegree` and a few catalogued works the page hides until `include works`).

```bash
npm test
npm run typecheck
npm run build
```

`GRAPH_SOURCE=error npm run dev` returns the same failure the API returns when `GOOGLE_SERVICE_ACCOUNT_JSON` is missing, so the on-page error can be checked locally.

`GRAPH_SOURCE=live npm run dev` reads the sheets. Put the service account JSON in `.env`:

```bash
GRAPH_SOURCE=live
GOOGLE_SERVICE_ACCOUNT_JSON={"type":"service_account",...}
```

The value is the raw JSON object on one line. Share the Compendium Database spreadsheet with the service account email as a viewer before trying this.

The sample fixture is not the full graph. A neighbor opened with `?focus=` locally only shows connections that are in the sample. With live credentials, `/api/graph` reads the sheets and returns that id's verified neighborhood.

Sample focuses in the fixture:

- `Q108301335` Priya Kambli and 16 makers
- `Q631103` Mean Girls (a work) and Emily De Margheriti
- `Q170599` Arctic Monkeys and STUMPS (orgs)

## Vercel

The production deploy follows `main`. Until this pull request is merged, that deployment is only the starter commit and its URL 404s. The working site is the pull request preview.

The owner imports the GitHub repo. In the import screen:

1. Framework preset: **Vite**
2. Build command: `npm run build` (typecheck, then `vite build`)
3. Output directory: `dist`
4. Install command: `npm install`
5. Node.js version: 22

Add an environment variable:

- Name: `GOOGLE_SERVICE_ACCOUNT_JSON`
- Value: the full service account key JSON
- Environments: Production and Preview

Vercel serves `api/graph.ts` as a serverless function. The page calls `GET /api/graph` and `GET /api/graph?focus=<id>`. Successful responses send `Cache-Control: public, s-maxage=300, stale-while-revalidate=300`. Errors send `Cache-Control: no-store`.

### Google

1. In Google Cloud, enable the **Google Sheets API**.
2. Create a service account and a JSON key.
3. Paste that JSON into `GOOGLE_SERVICE_ACCOUNT_JSON`. Do not commit it.
4. Share the Compendium Database spreadsheet with the service account's `client_email` as **Viewer**:
   - Compendium Database `1wpHe7lKXh7AlVlk_Q7rSL8EnOYhWJpb9o4xQRl6YbgU` (tabs Makers, Works, Orgs, Connections)

The function uses the readonly scope `https://www.googleapis.com/auth/spreadsheets.readonly` and does not write to the sheets. It reads those four tabs in one batch and joins `source_id` / `target_id` to `maker_id` / `work_id` / `org_id` using `source_kind` / `target_kind`, keeps edges whose `status` is `verified`, and skips blank ids, tombstone rows, and ids that are not on the entity tabs. Entity `Check Status` is not a filter. Each returned node includes `totalDegree`, the count of verified edges touching that node in the full Connections tab. The connection-types filter matches `type` case-insensitively and can hide any type present on those edges, including types beyond admiration and influence. Search and random only return makers with at least one verified connection whose endpoints both resolve. A focus id with no verified connections returns 404. The payload also includes a capped set of works that themselves have a verified connection, linked with a catalog edge when no verified edge already joins them to a visible maker. Catalog-only works stay off the graph. The page opens on creators only and can show those connected works from the filter bar.

## Stack

Vite, TypeScript, sigma.js 3, graphology, and graphology-layout-forceatlas2 in a web worker. Makers are white rectangles with a category-color square. Works are small colored dots. Orgs use the same rectangle with a double border. Edges are plain 1px straight gray lines.
