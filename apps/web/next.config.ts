import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Workspace packages ship TypeScript source; Next compiles them.
  transpilePackages: ["@changed-hands/mainnet", "@changed-hands/core", "@changed-hands/agent", "@changed-hands/governance", "@changed-hands/ens"],
  // Load viem from node_modules at runtime instead of bundling it: the Turbopack
  // production build compiled `normalize` from `viem/ens` to `undefined`, which broke
  // every ENS name check (ENSIP-15 normalisation) in production.
  serverExternalPackages: ["viem"],
};

export default nextConfig;
