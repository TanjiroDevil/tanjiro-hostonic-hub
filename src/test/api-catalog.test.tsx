import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { ApiCatalogView } from "../components/ApiCatalogView";

const dispatcher = path.resolve("api/[...slug].js");
const directories: string[] = [];
const metadata = { name: "Fixture endpoint", category: "custom", method: "GET", path: "/api/custom/fixture", description: "Fixture documentation", parameters: [{ name: "query", required: true, description: "Fixture input" }] };
const source = `module.exports = ${JSON.stringify(metadata)}; module.exports.handler = async (req, res) => res.end(JSON.stringify({ fixture: true }));`;

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), "api-catalog-"));
  directories.push(root);
  mkdirSync(path.join(root, "plugins/custom"), { recursive: true });
  writeFileSync(path.join(root, "plugins/package.json"), '{"type":"commonjs"}');
  writeFileSync(path.join(root, "plugins/custom/file-name.js"), source);
  return root;
}

function run(root: string, script: string) {
  const preamble = `const handler = require(${JSON.stringify(dispatcher)}); const fs = require('fs');
    async function request(url='/api/list', method='GET') {
      let body; const headers = {}; const res = { statusCode: 200, setHeader(k,v) { headers[k] = v; }, end(value) { body = value; } };
      await handler({ url, method }, res); return { status: res.statusCode, headers, body: JSON.parse(body) };
    }`;
  return JSON.parse(execFileSync(process.execPath, ["-e", preamble + `\n(async () => { ${script} })().catch(e => { console.error(e); process.exit(1); });`], { cwd: root, encoding: "utf8", env: { ...process.env, NODE_ENV: "production" } }));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("Plugin-driven catalog", () => {
  it("uses exported metadata, not filenames, and exposes no handlers", () => {
    const result = run(fixture(), `console.log(JSON.stringify(await request()));`);
    expect(result.status).toBe(200);
    expect(result.headers["Cache-Control"]).toContain("no-store");
    expect(result.body).toEqual({ success: true, totalEndpoints: 1, categories: { custom: [metadata] } });
  });

  it("detects addition, deletion, restoration, and metadata edits on the same warm dispatcher", () => {
    const result = run(fixture(), `
      const before = await request();
      const original = fs.readFileSync('plugins/custom/file-name.js', 'utf8');
      fs.unlinkSync('plugins/custom/file-name.js'); const removed = await request();
      fs.writeFileSync('plugins/custom/file-name.js', original); const restored = await request();
      fs.mkdirSync('plugins/new/nested', { recursive: true });
      fs.writeFileSync('plugins/new/nested/added.js', ${JSON.stringify(source.replace("Fixture endpoint", "Added endpoint").replace("/api/custom/fixture", "/api/custom/added"))});
      const added = await request();
      fs.writeFileSync('plugins/custom/file-name.js', original.replace('Fixture documentation', 'Updated documentation')); const edited = await request();
      console.log(JSON.stringify([before, removed, restored, added, edited]));`);
    expect(result.map((r: any) => r.body.totalEndpoints)).toEqual([1, 0, 1, 2, 2]);
    expect(result[1].body.categories).toEqual({});
    expect(result[2].body.categories.custom).toEqual([metadata]);
    // The folder decides the category, so a plugin dropped into plugins/new/ is
    // published under "new" even though its metadata says "custom".
    expect(result[3].body.categories.new.map((ep: any) => ep.name)).toContain("Added endpoint");
    expect(result[4].body.categories.custom.find((ep: any) => ep.name === metadata.name).description).toBe("Updated documentation");
  });

  it("dispatches the exported path and enforces its declared method", () => {
    const result = run(fixture(), `console.log(JSON.stringify([await request('/api/custom/fixture'), await request('/api/custom/fixture', 'POST'), await request('/api/list', 'POST'), await request('/api/custom/file-name')]));`);
    expect(result.map((r: any) => r.status)).toEqual([200, 405, 405, 404]);
    expect(result[0].body).toEqual({ fixture: true });
    expect(result[1].headers.Allow).toBe("GET");
  });

  it("answers a browser GET on a write-only endpoint with its usage", () => {
    const root = fixture();
    const postMeta = { ...metadata, method: "POST", path: "/api/custom/upload" };
    writeFileSync(path.join(root, "plugins/custom/upload.js"), `module.exports = ${JSON.stringify(postMeta)}; module.exports.handler = async (req, res) => res.end(JSON.stringify({ ok: true }));`);
    const result = run(root, `console.log(JSON.stringify([await request('/api/custom/upload'), await request('/api/custom/upload', 'POST'), await request('/api/custom/upload', 'DELETE')]));`);
    expect(result[0].status).toBe(200);
    expect(result[0].body.usage).toBe("POST /api/custom/upload");
    expect(result[0].body.parameters).toEqual(postMeta.parameters);
    expect(result[1].body).toEqual({ ok: true });
    expect(result[2].status).toBe(405);
  });

  it("takes the category from the plugin folder, not from the metadata", () => {
    const root = fixture();
    writeFileSync(path.join(root, "plugins/custom/file-name.js"), source.replace('"category":"custom"', '"category":"declared-wrong"'));
    const result = run(root, `console.log(JSON.stringify(await request()));`);
    expect(Object.keys(result.body.categories)).toEqual(["custom"]);
    expect(result.body.categories.custom[0].category).toBe("custom");
  });

  it("publishes a brand-new category folder with no other edit", () => {
    const root = fixture();
    mkdirSync(path.join(root, "plugins/media-tools"), { recursive: true });
    writeFileSync(path.join(root, "plugins/media-tools/convert.js"), source
      .replace("Fixture endpoint", "Convert media")
      .replace("/api/custom/fixture", "/api/media-tools/convert"));
    const result = run(root, `console.log(JSON.stringify(await request()));`);
    expect(Object.keys(result.body.categories).sort()).toEqual(["custom", "media-tools"]);
    expect(result.body.categories["media-tools"].map((ep: any) => ep.path)).toEqual(["/api/media-tools/convert"]);
    expect(result.body.totalEndpoints).toBe(2);
  });

  it("keeps a plugin that sits directly in plugins/ in the general category", () => {
    const root = fixture();
    writeFileSync(path.join(root, "plugins/root-level.js"), source.replace("/api/custom/fixture", "/api/general/root-level"));
    const result = run(root, `console.log(JSON.stringify(await request()));`);
    expect(Object.keys(result.body.categories).sort()).toEqual(["custom", "general"]);
  });

  it("skips a plugin with unusable metadata instead of failing the whole catalog", () => {
    const root = fixture();
    writeFileSync(path.join(root, "plugins/custom/file-name.js"), source.replace('"required":true', '"required":"yes"'));
    const result = run(root, `console.log(JSON.stringify(await request()));`);
    expect(result.status).toBe(200);
    expect(result.body.totalEndpoints).toBe(0);
    expect(result.body.categories).toEqual({});
    expect(result.body.skipped).toEqual([{ file: "custom/file-name.js", reason: 'Invalid entry in "parameters"' }]);
  });

  it("keeps the catalog up when a plugin file throws while loading", () => {
    const root = fixture();
    writeFileSync(path.join(root, "plugins/custom/broken.js"), "Sasukeeeee\n");
    const result = run(root, `console.log(JSON.stringify(await request()));`);
    expect(result.status).toBe(200);
    expect(result.body.totalEndpoints).toBe(1);
    expect(result.body.categories.custom.map((ep: any) => ep.path)).toEqual(["/api/custom/fixture"]);
    expect(result.body.skipped).toHaveLength(1);
    expect(result.body.skipped[0].file).toBe("custom/broken.js");
    expect(result.body.skipped[0].reason).toContain("is not defined");
  });

  it("skips a duplicate route and keeps the first one", () => {
    const root = fixture();
    mkdirSync(path.join(root, "plugins/other"), { recursive: true });
    writeFileSync(path.join(root, "plugins/other/dup.js"), source.replace("Fixture endpoint", "Duplicate endpoint"));
    const result = run(root, `console.log(JSON.stringify(await request()));`);
    expect(result.status).toBe(200);
    expect(result.body.totalEndpoints).toBe(1);
    expect(result.body.categories.custom[0].name).toBe(metadata.name);
    expect(result.body.skipped[0].reason).toContain("Duplicate route");
  });

  it("does not send a skipped list when every plugin loads", () => {
    const result = run(fixture(), `console.log(JSON.stringify(await request()));`);
    expect(result.body.skipped).toBeUndefined();
  });

  it("all real plugin files register with complete metadata", () => {
    const result = run(process.cwd(), `console.log(JSON.stringify(await request()));`);
    expect(result.status).toBe(200);
    const entries = Object.values(result.body.categories).flat() as typeof metadata[];
    expect(result.body.totalEndpoints).toBe(entries.length);
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.every((ep) => !!ep.name && !!ep.category && !!ep.path && !!ep.description && ep.parameters.every((p) => typeof p.required === "boolean"))).toBe(true);
  });
});

function renderCatalog() {
  return render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><ApiCatalogView /></MemoryRouter></QueryClientProvider>);
}

describe("Live catalog UI", () => {
  it("renders fetched metadata and removes an endpoint and its documentation on refresh", async () => {
    const fetch = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, totalEndpoints: 1, categories: { custom: [metadata] } }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, totalEndpoints: 0, categories: {} }) });
    vi.stubGlobal("fetch", fetch);
    renderCatalog();
    expect(await screen.findByRole("heading", { name: metadata.name })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Documentation" }));
    expect(screen.getByText("Fixture input")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Refresh catalog" }));
    expect(await screen.findByText("No API endpoints are currently available.")).toBeInTheDocument();
    expect(screen.queryByText(metadata.name)).not.toBeInTheDocument();
    expect(screen.queryByText("Fixture input")).not.toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith("/api/list", expect.objectContaining({ cache: "no-store" }));
  });

  it("shows an error without any static fallback", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 503 }));
    renderCatalog();
    expect(await screen.findByRole("alert")).toHaveTextContent("HTTP 503");
    expect(screen.queryByTestId("endpoint-card")).not.toBeInTheDocument();
  });
});