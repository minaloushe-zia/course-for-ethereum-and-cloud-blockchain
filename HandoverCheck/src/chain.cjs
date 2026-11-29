const fs = require("node:fs");
const { ethers } = require("ethers");
const solc = require("solc");

function compile() {
    const content = fs.readFileSync(require("node:path").join(__dirname, "../contracts/HandoverCheck.sol"), "utf8");
    const input = {
        language: "Solidity",
        sources: { "HandoverCheck.sol": { content } },
        settings: {
            optimizer: { enabled: true, runs: 200 },
            outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } }
        }
    };
    const result = JSON.parse(solc.compile(JSON.stringify(input)));
    const errors = (result.errors || []).filter(item => item.severity === "error");
    if (errors.length) throw new Error(errors.map(item => item.formattedMessage).join("\n"));
    const artifact = result.contracts["HandoverCheck.sol"].HandoverCheck;
    return { abi: artifact.abi, bytecode: "0x" + artifact.evm.bytecode.object };
}

async function deploy(signer, artifact = compile()) {
    const contract = await new ethers.ContractFactory(artifact.abi, artifact.bytecode, signer).deploy();
    await contract.deployed();
    return contract;
}

async function localChain(artifact, database, mnemonic) {
    const ganache = require("ganache");
    const engine = ganache.provider({
        logging: { quiet: true },
        chain: { chainId: 31337 },
        wallet: { totalAccounts: 4, ...(mnemonic ? { mnemonic } : {}) },
        ...(database ? { database: { dbPath: database } } : {})
    });
    const provider = new ethers.providers.Web3Provider(engine);
    provider.pollingInterval = 100;
    const addresses = await provider.listAccounts();
    return { engine, provider, addresses, deploy: () => deploy(provider.getSigner(addresses[0]), artifact) };
}

module.exports = { compile, deploy, localChain };
