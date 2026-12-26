import type { ServerResponse } from "node:http";
import { loadEnv, type Connect, type Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { buildGraph } from "./src/graph/build";
import { NO_STORE } from "./src/graph/http";
import { randomMaker, searchMakers } from "./src/graph/search";
import { GraphBuildError, type SheetTables } from "./src/graph/types";
import tables from "./fixtures/tables.json";

const fixture = tables as SheetTables;

function focusFrom(url: string | undefined): string | null {
  const query = url?.includes("?") ? url.slice(url.indexOf("?")) : "";
  const focus = new URLSearchParams(query).get("focus")?.trim();
  return focus ? focus : null;
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", NO_STORE);
  res.end(JSON.stringify(body));
}

function graphApi(env: Record<string, string>): Plugin {
  const handler: Connect.NextHandleFunction = async (req, res, next) => {
    const url = req.url ?? "";
    const search = url.startsWith("/api/search");
    if (!url.startsWith("/api/graph") && !search) {
      next();
      return;
    }
    if (req.method !== "GET") {
      res.statusCode = 405;
      res.setHeader("allow", "GET");
      res.setHeader("cache-control", NO_STORE);
      res.end(JSON.stringify({ error: "method not allowed" }));
      return;
    }
    const source = env.GRAPH_SOURCE || "fixture";
    try {
      if (source === "error") {
        send(res, 500, { error: "GOOGLE_SERVICE_ACCOUNT_JSON is not set" });
        return;
      }
      if (search) {
        const params = new URLSearchParams(url.includes("?") ? url.slice(url.indexOf("?")) : "");
        const live = source === "live" ? await import("./api/sheets") : null;
        const sourceTables = live ? await live.loadTables() : fixture;
        if (params.get("random") === "1") {
          const maker = randomMaker(sourceTables, Math.random, params.get("except"));
          if (!maker) send(res, 404, { error: "no maker with a verified connection" });
          else send(res, 200, maker);
          return;
        }
        send(res, 200, { makers: searchMakers(sourceTables, params.get("q") ?? "") });
        return;
      }
      if (source === "live") {
        const { loadGraph } = await import("./api/sheets");
        send(res, 200, await loadGraph(focusFrom(url)));
        return;
      }
      send(res, 200, buildGraph(fixture, focusFrom(url)));
    } catch (error) {
      const status = error instanceof GraphBuildError ? error.status : 500;
      const message = error instanceof GraphBuildError ? error.message : "Could not load the graph";
      if (!(error instanceof GraphBuildError)) console.error(error);
      send(res, status, { error: message });
    }
  };

  return {
    name: "compendium-graph-api",
    configureServer(server) {
      server.middlewares.use(handler);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler);
    },
  };
}

export default defineConfig(({ mode }) => {
  const fileEnv = loadEnv(mode, process.cwd(), "");
  for (const key of ["GRAPH_SOURCE", "GOOGLE_SERVICE_ACCOUNT_JSON"]) {
    if (!process.env[key] && fileEnv[key]) process.env[key] = fileEnv[key];
  }
  return {
    plugins: [graphApi({ GRAPH_SOURCE: process.env.GRAPH_SOURCE ?? "" })],
    test: {
      environment: "node",
      include: ["src/**/*.test.ts"],
    },
  };
});
