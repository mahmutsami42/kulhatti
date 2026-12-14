import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["socket.io", "engine.io", "ws"],
  reactStrictMode: false,
};

export default nextConfig;
