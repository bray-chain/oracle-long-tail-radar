import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    // @anchor-lang/core's browser bundle still contains a require("fs")
    // (NodeWallet.local, never called in the browser). Stub it out for
    // browser builds so the client bundle compiles.
    resolveAlias: {
      fs: { browser: "./lib/empty.ts" },
    },
  },
};

export default nextConfig;
