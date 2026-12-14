import { rm, readFile } from "node:fs/promises";

import { build } from "esbuild";
import { execFileSync } from "node:child_process";

await rm("build", { recursive: true, force: true });

// Evaluate the same typed projection used in development once per package.
// Server processes can load the compact data directly on every Node version.
await build({
  entryPoints: ["src/contracts/runtime-operations.ts"],
  outfile: "build/runtime-operations.mjs",
  bundle: true,
  format: "esm",
  platform: "node",
});
const { RUNTIME_OPERATIONS } = await import("../build/runtime-operations.mjs");
await rm("build/runtime-operations.mjs");

await build({
  plugins: [{
    name: "pinned-runtime-contracts",
    setup(builder) {
      builder.onLoad({ filter: /[/\\]contracts[/\\]runtime-operations\.ts$/ }, () => ({
        contents: `export const RUNTIME_OPERATIONS = ${JSON.stringify(RUNTIME_OPERATIONS)};`,
      }));
    },
  }],
  entryPoints: [
    "src/index.ts",
    "src/server.ts",
    "src/readiness-cli.ts",
    "src/sse.ts",
    "src/streamable-http.ts",
  ],
  outdir: "build",
  define: { __PACKAGE_VERSION__: JSON.stringify(JSON.parse(await readFile("package.json", "utf8")).version) },
  bundle: true,
  splitting: true,
  format: "esm",
  platform: "node",
  target: "node22",
  packages: "external",
  minify: true,
  sourcemap: false,
  legalComments: "none",
  chunkNames: "chunks/[name]-[hash]",
  logLevel: "info",
});

// Publish library declarations alongside the bundled import entrypoint.
execFileSync(process.execPath, ["node_modules/typescript/bin/tsc", "--emitDeclarationOnly", "--outDir", "build/types"], { stdio: "inherit" });
