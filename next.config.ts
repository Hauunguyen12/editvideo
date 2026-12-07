import type { NextConfig } from "next";
import buildState from "./scripts/build-state.cjs";
const config: NextConfig = {
  serverExternalPackages: ["better-sqlite3"],
  env: {
    NEXT_PUBLIC_VIBE_BUILD_FINGERPRINT: buildState.fingerprint(process.cwd()),
  },
};
export default config;
