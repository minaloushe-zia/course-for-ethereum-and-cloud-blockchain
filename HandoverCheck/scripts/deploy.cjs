const { ethers } = require("ethers");
const { deploy } = require("../src/chain.cjs");

async function main() {
    const { RPC_URL, DEPLOYER_PRIVATE_KEY, EXPECTED_CHAIN_ID } = process.env;
    if (!RPC_URL || !DEPLOYER_PRIVATE_KEY || !EXPECTED_CHAIN_ID) {
        throw new Error("Set RPC_URL, DEPLOYER_PRIVATE_KEY and EXPECTED_CHAIN_ID before deploying.");
    }
    const provider = new ethers.providers.JsonRpcProvider(RPC_URL);
    const { chainId } = await provider.getNetwork();
    if (chainId !== Number(EXPECTED_CHAIN_ID)) throw new Error("RPC chain ID does not match EXPECTED_CHAIN_ID.");
    const contract = await deploy(new ethers.Wallet(DEPLOYER_PRIVATE_KEY, provider));
    const receipt = await contract.deployTransaction.wait();
    console.log(JSON.stringify({ chainId, CONTRACT_ADDRESS: contract.address, DEPLOYMENT_BLOCK: receipt.blockNumber,
        transactionHash: receipt.transactionHash, gasUsed: receipt.gasUsed.toString() }, null, 2));
}

main().catch(error => {
    console.error(error.reason || error.code || error.message);
    process.exitCode = 1;
});
