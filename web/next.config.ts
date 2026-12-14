import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Private build dirs (NEXT_DIST_DIR=.next-design-<name>) keep a running `next start` on .next undisturbed.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  webpack: (config) => {
    // Optional peer deps of wallet SDKs (react-native / pino-pretty); not needed in the browser.
    config.resolve.fallback = {
      ...config.resolve.fallback,
      "@react-native-async-storage/async-storage": false,
    };
    config.externals = [...(config.externals ?? []), "pino-pretty", "lokijs", "encoding"];
    return config;
  },
};

export default nextConfig;
