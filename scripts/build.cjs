const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { fingerprint } = require("./build-state.cjs");
const root = path.resolve(__dirname, "..");
const before = fingerprint(root);
const child = spawn(
  process.execPath,
  [path.join(root, "node_modules", "next", "dist", "bin", "next"), "build"],
  { cwd: root, windowsHide: true, stdio: "inherit" },
);
child.on("error", (error) => {
  console.error(error);
  process.exitCode = 1;
});
child.on("exit", (code) => {
  if (code !== 0) {
    process.exitCode = code || 1;
    return;
  }
  if (fingerprint(root) !== before) {
    console.error(
      "Source files changed during build. Run npm run build again.",
    );
    process.exitCode = 1;
    return;
  }
  fs.writeFileSync(
    path.join(root, ".next", "vibe-build.json"),
    JSON.stringify({
      fingerprint: before,
      buildId: fs
        .readFileSync(path.join(root, ".next", "BUILD_ID"), "utf8")
        .trim(),
    }),
  );
});
