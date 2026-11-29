import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  webpack(config) {
    // Human.js's export map would pick its Node build (needs tfjs-node) on the server pass.
    // Face code only runs in the browser, so always use the self-contained browser bundle.
    config.resolve.alias = {
      ...config.resolve.alias,
      "human-browser$": `${process.cwd()}/node_modules/@vladmandic/human/dist/human.esm.js`,
    };
    return config;
  },
  async headers() {
    return [
      {
        // Face models (~10 MB): download once, then reuse from the phone's cache.
        source: "/models/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=2592000, immutable" }],
      },
    ];
  },
};

export default nextConfig;
