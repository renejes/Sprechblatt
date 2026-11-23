import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const outDir = path.join(rootDir, "src-tauri", "resources", "agent-bridge");
const srcRunner = path.join(rootDir, "agent-bridge", "runner.mjs");
const rootNodeModules = path.join(rootDir, "node_modules");

function collectPackages(entryPkgs) {
  const visited = new Set();
  const queue = [...entryPkgs];

  while (queue.length > 0) {
    const pkg = queue.shift();
    if (!pkg || visited.has(pkg)) continue;
    const pkgDir = path.join(rootNodeModules, pkg);
    const pkgJsonPath = path.join(pkgDir, "package.json");
    if (!fs.existsSync(pkgJsonPath)) continue;

    visited.add(pkg);
    const meta = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8"));
    const deps = [
      ...Object.keys(meta.dependencies ?? {}),
      ...Object.keys(meta.peerDependencies ?? {}),
      ...Object.keys(meta.optionalDependencies ?? {}).filter((d) =>
        d.includes(`-${process.platform}-${process.arch}`)
      ),
    ];
    for (const dep of deps) {
      if (!visited.has(dep)) {
        queue.push(dep);
      }
    }
  }
  return [...visited].sort();
}

const packages = collectPackages(["@cursor/sdk"]);

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(path.join(outDir, "node_modules"), { recursive: true });

fs.copyFileSync(srcRunner, path.join(outDir, "runner.mjs"));
fs.writeFileSync(
  path.join(outDir, "package.json"),
  JSON.stringify(
    {
      name: "sprechblatt-agent-bridge",
      private: true,
      type: "module",
    },
    null,
    2
  ) + "\n"
);

for (const pkg of packages) {
  const srcPkg = path.join(rootNodeModules, pkg);
  const destPkg = path.join(outDir, "node_modules", pkg);
  fs.mkdirSync(path.dirname(destPkg), { recursive: true });
  fs.cpSync(srcPkg, destPkg, { recursive: true, dereference: true });
}

const signingIdentity = process.env.APPLE_SIGNING_IDENTITY?.trim();
if (process.platform === "darwin" && signingIdentity) {
  const entitlements = path.join(rootDir, "src-tauri", "Entitlements.plist");
  const speechHelper = path.join(
    rootDir,
    "src-tauri",
    "bin",
    "sprechblatt-speech-helper"
  );
  if (fs.existsSync(speechHelper)) {
    execFileSync("codesign", [
      "--force",
      "--options",
      "runtime",
      "--timestamp",
      "--entitlements",
      entitlements,
      "--sign",
      signingIdentity,
      speechHelper,
    ]);
  }

  const nestedBinaries = [
    path.join(
      outDir,
      "node_modules",
      "@cursor",
      `sdk-${process.platform}-${process.arch}`,
      "bin",
      "rg"
    ),
    path.join(
      outDir,
      "node_modules",
      "@cursor",
      `sdk-${process.platform}-${process.arch}`,
      "bin",
      "cursorsandbox"
    ),
    path.join(
      outDir,
      "node_modules",
      "@cursor",
      `sdk-${process.platform}-${process.arch}`,
      "vendor",
      "tree-sitter",
      "binding.node"
    ),
    path.join(
      outDir,
      "node_modules",
      "@cursor",
      `sdk-${process.platform}-${process.arch}`,
      "vendor",
      "tree-sitter-bash",
      "binding.node"
    ),
  ];

  for (const binPath of nestedBinaries) {
    if (fs.existsSync(binPath)) {
      execFileSync("codesign", [
        "--force",
        "--options",
        "runtime",
        "--timestamp",
        "--sign",
        signingIdentity,
        binPath,
      ]);
    }
  }
  console.log(
    `[stage-agent-bridge] Eingebettete Binaries signiert mit "${signingIdentity}".`
  );
}

console.log(
  `[stage-agent-bridge] ${packages.length} Pakete (${packages.join(", ")}) + runner.mjs nach ${outDir} kopiert.`
);
