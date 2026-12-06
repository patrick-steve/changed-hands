// In-process Hardhat network used only by tests. Unit tests run on a plain chain; fork tests call
// hardhat_reset with Sepolia forking at runtime (see test/helpers/chain.ts). chainId matches Sepolia
// so Bloxchain's EIP-712 domain (block.chainid) agrees with the viem chain used for signing.
/** @type {import('hardhat/config').HardhatUserConfig} */
module.exports = {
  networks: {
    hardhat: {
      chainId: 11155111,
      hardfork: 'prague',
      blockGasLimit: 120_000_000,
      accounts: { count: 0 },
    },
  },
};
