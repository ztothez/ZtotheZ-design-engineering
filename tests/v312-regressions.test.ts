import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { auditRepository } from "../src/audit/scanner.js";
import { verifyUiRuntime } from "../src/runtime/verifier.js";

test("v3.1.2: ZTDE-SEC-001 allows Fetch API credentials enum values but still flags hardcoded secrets", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ztde-v312-cred-"));
  try {
    await mkdir(join(dir, "src"), { recursive: true });
    await writeFile(
      join(dir, "package.json"),
      JSON.stringify({ name: "fixture", scripts: { build: "echo ok", test: "echo ok", typecheck: "echo ok" } }),
    );
    await writeFile(
      join(dir, "src", "api.ts"),
      [
        'export async function loadSession() {',
        '  const isLoading = true;',
        '  try {',
        '    await fetch("/api/a", { credentials: "same-origin" });',
        '    await fetch("/api/b", { credentials: "include" });',
        '    await fetch("/api/c", { credentials: "omit" });',
        '    return isLoading;',
        '  } catch (error) {',
        '    return error;',
        '  }',
        '}',
      ].join("\n"),
    );

    const cleanReport = await auditRepository(dir);
    assert.equal(
      cleanReport.findings.some((f) => f.ruleId === "ZTDE-SEC-001"),
      false,
      "Fetch API credentials modes must not trigger ZTDE-SEC-001",
    );

    await writeFile(
      join(dir, "src", "leaked.ts"),
      'export const config = { credentials: "admin:super-secret-value" };\n',
    );
    const leakedReport = await auditRepository(dir);
    assert.equal(
      leakedReport.findings.some((f) => f.ruleId === "ZTDE-SEC-001"),
      true,
      "Non-enum hardcoded credentials must still trigger ZTDE-SEC-001",
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("v3.1.2: scanner ignores dist-offline and ZTDE-STATE-001 skips non-UI scripts/", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ztde-v312-ignore-"));
  try {
    await mkdir(join(dir, "dist-offline"), { recursive: true });
    await mkdir(join(dir, "scripts"), { recursive: true });
    await mkdir(join(dir, "src"), { recursive: true });
    await writeFile(
      join(dir, "package.json"),
      JSON.stringify({ name: "fixture", scripts: { build: "echo ok", test: "echo ok", typecheck: "echo ok" } }),
    );
    await writeFile(
      join(dir, "dist-offline", "bundle.js"),
      'const secret = "should-be-ignored-in-dist-offline";\n',
    );
    await writeFile(
      join(dir, "scripts", "release-check.ts"),
      'export async function ping() { return fetch("https://example.com"); }\n',
    );
    await writeFile(
      join(dir, "src", "index.ts"),
      'export const ok = true;\n',
    );

    const report = await auditRepository(dir);
    assert.equal(
      report.findings.some((f) => f.file.startsWith("dist-offline")),
      false,
      "dist-offline/ must be ignored by audit scanner",
    );
    assert.equal(
      report.findings.some((f) => f.ruleId === "ZTDE-STATE-001" && f.file.startsWith("scripts/")),
      false,
      "ZTDE-STATE-001 must skip non-UI scripts/ directory",
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("v3.1.2: strict-CSP (style-src 'self') restores text-resize styles via CSSOM without ZTDE-RUNTIME-002 CSP errors", async () => {
  const css = [
    "body { margin: 0; font-family: sans-serif; font-size: 16px; line-height: 1.5; color: #111; background: #fff; }",
    "main { max-width: 720px; margin: 0 auto; padding: 24px; }",
    "h1 { font-size: 24px; margin: 0 0 12px; }",
    "p { margin: 0 0 12px; }",
    "button { min-height: 44px; min-width: 44px; padding: 10px 16px; background: #111; color: #fff; border: none; }",
  ].join("\n");
  const html = [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8"><title>Strict CSP Test</title>',
    '<link rel="stylesheet" href="/app.css"></head>',
    "<body><main><h1>Strict CSP Page</h1><p>Body text that resizes cleanly.</p>",
    '<button type="button">Continue</button></main></body></html>',
  ].join("");

  const server = createServer((req, res) => {
    if (req.url === "/app.css") {
      res.writeHead(200, { "content-type": "text/css; charset=utf-8" });
      res.end(css);
      return;
    }
    res.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": "default-src 'self'; style-src 'self'",
    });
    res.end(html);
  });

  await new Promise<void>((resolveListen) => server.listen(0, "127.0.0.1", () => resolveListen()));
  const address = server.address();
  assert(address && typeof address === "object");
  const outputDirectory = await mkdtemp(join(tmpdir(), "ztde-v312-csp-"));

  try {
    const report = await verifyUiRuntime({
      url: `http://127.0.0.1:${address.port}/`,
      outputDirectory,
      viewports: [{ name: "desktop", width: 1280, height: 800 }],
      colorSchemes: ["light"],
      settleMs: 50,
    });

    const cspErrors = report.findings.filter(
      (f) => f.checkId === "ZTDE-RUNTIME-002" && /content security policy/i.test(f.message),
    );
    assert.deepEqual(
      cspErrors,
      [],
      `Strict-CSP page must not receive ZTDE-RUNTIME-002 CSP errors: ${JSON.stringify(cspErrors)}`,
    );

    const screenshot = report.screenshots.find((s) => s.name.includes("desktop"));
    assert(screenshot, "Expected desktop screenshot");
    assert(
      screenshot.height < 2_000,
      `Screenshot height should stay normal after text-resize cleanup, got ${screenshot.height}px`,
    );
  } finally {
    server.close();
    await rm(outputDirectory, { recursive: true, force: true });
  }
});
