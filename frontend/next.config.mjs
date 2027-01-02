import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  images: {
    unoptimized: true,
  },
  async headers() {
    const noReferrer = [
      { key: "Referrer-Policy", value: "no-referrer" },
    ];
    return [
      { source: "/invitations/accept", headers: noReferrer },
      { source: "/accept-invitation", headers: noReferrer },
      { source: "/login", headers: noReferrer },
    ];
  },
  webpack(config) {
    config.resolve.alias = {
      ...config.resolve.alias,
      "@": path.resolve(__dirname, "src"),
    };
    return config;
  },
};

export default nextConfig;
