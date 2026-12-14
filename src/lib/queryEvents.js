import deployedData from "../contracts/deployedContracts.json";

// Public Sepolia servers refuse a history search wider than 50,000 blocks.
const MAX_RANGE = 50000;
const SEPOLIA_CHAIN_ID = 11155111;
const SEPOLIA_BLOCK_SECONDS = 12;
const MARGIN_BLOCKS = 1000;

// A block safely before the contracts were deployed. Counting 12 seconds per block can only
// reach further back than needed (some slots are empty), never skip past the deployment.
function firstBlock(latest) {
  const deployed = Date.parse(deployedData.firstDeployedAt || deployedData.deployedAt);
  if (deployedData.chainId !== SEPOLIA_CHAIN_ID || !deployed) return 0;
  const age = Math.ceil((Date.now() - deployed) / 1000 / SEPOLIA_BLOCK_SECONDS);
  return Math.max(0, latest - age - MARGIN_BLOCKS);
}

/** Same result as contract.queryFilter(filter) over the deployment's whole history. */
export async function queryEvents(contract, filter, toBlock) {
  const provider = contract.runner.provider || contract.runner;
  const latest = toBlock ?? (await provider.getBlockNumber());
  const ranges = [];
  for (let from = firstBlock(latest); from <= latest; from += MAX_RANGE) {
    ranges.push([from, Math.min(from + MAX_RANGE - 1, latest)]);
  }
  const pages = await Promise.all(ranges.map(([from, to]) => contract.queryFilter(filter, from, to)));
  return pages.flat();
}
