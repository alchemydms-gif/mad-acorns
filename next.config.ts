import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The dev server allows localhost. Agents and browsers also open 127.0.0.1.
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  experimental: {
    // Handle screenshots are 5 MB. New-post photos are 4 MB.
    // The default Server Action body is 1 MB.
    serverActions: {
      bodySizeLimit: "6mb",
    },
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
