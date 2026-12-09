import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Suppliers upload terms of business and compliance documents (up to 10 MB each, checked in the
  // actions). Both limits sit just above that so the action can refuse a large file with a clear
  // message. The proxy (src/proxy.ts) buffers request bodies and cuts them off at its own limit
  // (10 MB by default), which breaks the form data ("Unexpected end of form"), so it must match.
  experimental: { serverActions: { bodySizeLimit: "11mb" }, proxyClientMaxBodySize: "11mb" },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
