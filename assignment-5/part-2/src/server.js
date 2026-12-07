'use strict';

const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { formatEther, parseEther } = require('ethers').utils;
const { createLab } = require('./lab');

const files = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
]);

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function range(value, name, low, high) {
  if (!Number.isInteger(value) || value < low || value > high) {
    throw new Error(`${name} must be an integer from ${low} to ${high}`);
  }
  return value;
}

async function readInput(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) throw new Error('Send JSON');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 2048) throw new Error('Request too large');
    chunks.push(chunk);
  }
  const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Send a JSON object');
  return value;
}

function reason(error) {
  return error.error?.data?.reason || error.error?.data?.message || error.reason || error.message;
}

async function createApplication({ chainId = 31337, profile = 'Local', dataDir, draw } = {}) {
  const lab = await createLab({ chainId, dataDir, draw });
  const { accounts, contract, deployment, minimumBet, provider, settlePending } = lab;
  let pending = Promise.resolve();
  const serialize = (action) => {
    const execution = pending.then(action);
    pending = execution.catch(() => {});
    return execution;
  };

  async function state(query) {
    const account = range(Number(query.get('account') || 1), 'Account', 1, 100);
    const current = (await contract.currentRoundId()).toNumber();
    const roundToInspect = range(Number(query.get('round') || Math.max(1, current - 1)), 'Round', 1, current);
    const [bets, pool, pendingDraw, selection, result, claimable] = await Promise.all([
      contract.numberOfBets(), contract.totalBet(), contract.awaitingRandomness(),
      contract.playerBetsNumber(current, accounts[account]), contract.completedRounds(roundToInspect),
      contract.claimable(roundToInspect, accounts[account]),
    ]);
    return {
      profile, chainId, deployment, current, bets: bets.toNumber(), capacity: 100,
      pool: formatEther(pool), minimumBet: formatEther(minimumBet), pendingDraw, account: accounts[account],
      selection: selection.toNumber(), roundToInspect, result: result.winner.isZero() ? null : {
        winner: result.winner.toNumber(), winners: result.winners.toNumber(),
        prizePerWinner: formatEther(result.prizePerWinner), carryover: formatEther(result.carryover),
      },
      claimable: formatEther(claimable),
    };
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const { pathname, searchParams } = url;
    if (req.method === 'GET') {
      const file = files.get(pathname);
      if (file) {
        const [name, type] = file;
        const data = await fs.readFile(path.join(__dirname, '../web', name));
        res.writeHead(200, {
          'Content-Type': type,
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'self'; object-src 'none'; frame-ancestors 'none'",
        });
        return res.end(data);
      }
      if (pathname === '/health') return json(res, 200, { ready: true, profile, deployment });
      if (pathname === '/api/state') return json(res, 200, await serialize(() => state(searchParams)));
    }
    if (req.method === 'POST' && ['/api/bet', '/api/claim'].includes(pathname)) {
      const origin = req.headers.origin;
      if (origin && origin !== `http://${req.headers.host}`) return json(res, 403, { error: 'Use the private lab origin' });
      const input = await readInput(req);
      const account = range(input.account, 'Account', 1, 100);
      const signer = contract.connect(provider.getSigner(account));
      const body = await serialize(async () => {
        if (pathname === '/api/claim') {
          const round = range(input.round, 'Round', 1, (await contract.currentRoundId()).toNumber());
          const receipt = await (await signer.claimPrize(round)).wait();
          return { hash: receipt.transactionHash, block: receipt.blockNumber };
        }
        const number = range(input.number, 'Number', 1, 10);
        if (typeof input.amount !== 'string' || !/^\d{1,2}(?:\.\d{1,18})?$/.test(input.amount)) {
          throw new Error('Enter a decimal amount of test ETH');
        }
        const receipt = await (await signer.bet(number, { value: parseEther(input.amount) })).wait();
        let drawReceipt = null;
        try { drawReceipt = await settlePending(); }
        catch (error) { console.error('Pending draw will be retried:', reason(error)); }
        return { hash: receipt.transactionHash, block: receipt.blockNumber, draw: drawReceipt };
      });
      return json(res, 200, body);
    }
    return json(res, 404, { error: 'Unknown route' });
  }

  function listener(req, res) {
    return handle(req, res).catch((error) => {
      if (!res.headersSent) json(res, 400, { error: reason(error) });
      else res.destroy(error);
    });
  }
  let retrying = false;
  const ticker = setInterval(async () => {
    if (retrying) return;
    retrying = true;
    try { await serialize(settlePending); }
    catch (error) { console.error('Pending draw retry:', reason(error)); }
    finally { retrying = false; }
  }, 2000);
  return {
    lab, listener,
    async close() {
      clearInterval(ticker);
      await pending;
      await lab.close();
    },
  };
}

async function start({ host = '127.0.0.1', port = 8080, ...options } = {}) {
  const application = await createApplication(options);
  const server = http.createServer(application.listener);
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, resolve);
    });
  } catch (error) {
    await application.close();
    throw error;
  }
  return {
    lab: application.lab, url: `http://${host}:${server.address().port}`,
    async close() {
      try { await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
      finally { await application.close(); }
    },
  };
}

if (require.main === module) {
  start({
    host: process.env.HOST || '127.0.0.1', port: Number(process.env.PORT || process.env.HOST_PORT || 8080),
    chainId: Number(process.env.CHAIN_ID || 31337), profile: process.env.LAB_PROFILE || 'Local',
    dataDir: process.env.DATA_DIR,
  }).then((app) => {
    console.log(JSON.stringify({ url: app.url, deployment: app.lab.deployment }, null, 2));
    for (const signal of ['SIGINT', 'SIGTERM']) {
      process.once(signal, () => app.close().catch((error) => { console.error(error); process.exitCode = 1; }));
    }
  }).catch((error) => { console.error(error); process.exitCode = 1; });
}

module.exports = { createApplication, start };
