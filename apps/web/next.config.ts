import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Workspace packages ship TypeScript source; Next compiles them.
  transpilePackages: ["@changed-hands/mainnet", "@changed-hands/core", "@changed-hands/agent", "@changed-hands/governance", "@changed-hands/ens"],
};

export default nextConfig;
