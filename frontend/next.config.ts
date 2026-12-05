import { networkInterfaces } from "node:os";
import type { NextConfig } from "next";

const localIPv4 = Object.values(networkInterfaces())
  .flatMap((addresses) => addresses ?? [])
  .filter(({ family, internal, address }) =>
    family === "IPv4" && !internal &&
    /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(address),
  )
  .map(({ address }) => address);

const nextConfig: NextConfig = {
  allowedDevOrigins: localIPv4,
  /* config options here */
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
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
