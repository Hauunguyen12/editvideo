const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");

function fingerprint(root) {
  const hash = createHash("sha256");
  function add(relative) {
    const file = path.join(root, relative);
    if (!fs.existsSync(file)) return;
    const info = fs.lstatSync(file);
    if (info.isSymbolicLink()) return;
    if (info.isDirectory()) {
      for (const name of fs.readdirSync(file).sort())
        add(path.join(relative, name));
    } else {
      hash.update(relative.replaceAll("\\", "/") + "\0");
      hash.update(fs.readFileSync(file));
      hash.update("\0");
    }
  }
  for (const file of [
    "src",
    "public",
    "scripts",
    "package.json",
    "package-lock.json",
    "next.config.ts",
    "tsconfig.json",
    "postcss.config.mjs",
  ])
    add(file);
  return hash.digest("hex");
}

function fresh(root) {
  try {
    const stamp = JSON.parse(
      fs.readFileSync(path.join(root, ".next", "vibe-build.json"), "utf8"),
    );
    return (
      stamp.fingerprint === fingerprint(root) &&
      stamp.buildId ===
        fs.readFileSync(path.join(root, ".next", "BUILD_ID"), "utf8").trim()
    );
  } catch {
    return false;
  }
}
module.exports = { fingerprint, fresh };
