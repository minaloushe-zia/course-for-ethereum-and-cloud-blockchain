'use strict';

const { randomInt } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { ethers } = require('ethers');
const ganache = require('ganache');
const solc = require('solc');

function compile(source) {
  const input = {
    language: 'Solidity',
    sources: { 'CasinoLab.sol': { content: source } },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      evmVersion: 'byzantium',
      outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object'] } },
    },
  };
  const output = JSON.parse(solc.compileStandardWrapper(JSON.stringify(input)));
  const errors = (output.errors || []).filter(({ severity }) => severity === 'error');
  if (errors.length) throw new Error(errors.map(({ formattedMessage }) => formattedMessage).join('\n'));
  return output.contracts['CasinoLab.sol'].CasinoLab;
}

async function createLab({ chainId, dataDir, draw = () => randomInt(1, 11) }) {
  const source = await fs.readFile(path.join(__dirname, '../contracts/CasinoLab.sol'), 'utf8');
  const artifact = compile(source);
  if (dataDir) await fs.mkdir(dataDir, { recursive: true });
  const rpc = ganache.provider({
    chain: { chainId, networkId: chainId },
    logging: { quiet: true },
    wallet: { seed: `course-casino-${chainId}`, totalAccounts: 101, defaultBalance: 20 },
    ...(dataDir ? { database: { dbPath: path.join(dataDir, 'chain') } } : {}),
  });
  const provider = new ethers.providers.Web3Provider(rpc, { name: 'Private course chain', chainId });
  provider.pollingInterval = 100;

  try {
    const factory = new ethers.ContractFactory(artifact.abi, `0x${artifact.evm.bytecode.object}`, provider.getSigner(0));
    const accounts = await provider.listAccounts();
    const manifest = dataDir && path.join(dataDir, 'deployment.json');
    let deployment;
    if (manifest) {
      const saved = await fs.readFile(manifest, 'utf8').catch((error) => {
        if (error.code !== 'ENOENT') throw error;
        return null;
      });
      if (saved) deployment = JSON.parse(saved);
    }
    if (deployment) {
      const code = await provider.getCode(deployment.address);
      if (deployment.chainId !== chainId || code !== `0x${artifact.evm.deployedBytecode.object}`) {
        throw new Error('Saved data belongs to a different chain or contract version');
      }
    } else {
      const deployed = await factory.deploy();
      const receipt = await deployed.deployTransaction.wait();
      deployment = { chainId, address: deployed.address, transactionHash: receipt.transactionHash, block: receipt.blockNumber };
      if (manifest) {
        await fs.writeFile(`${manifest}.new`, JSON.stringify(deployment, null, 2));
        await fs.rename(`${manifest}.new`, manifest);
      }
    }

    const contract = factory.attach(deployment.address);
    const minimumBet = await contract.minimumBet();

    async function settlePending() {
      if (!(await contract.awaitingRandomness())) return null;
      const round = await contract.currentRoundId();
      const receipt = await (await contract.settle(round, draw())).wait();
      const result = receipt.events.find(({ event }) => event === 'RoundSettled').args;
      return { round: round.toNumber(), winner: result.winner.toNumber(), hash: receipt.transactionHash };
    }

    await settlePending();
    return { accounts, contract, deployment, minimumBet, provider, settlePending, close: () => rpc.disconnect() };
  } catch (error) {
    await rpc.disconnect();
    throw error;
  }
}

module.exports = { createLab };
