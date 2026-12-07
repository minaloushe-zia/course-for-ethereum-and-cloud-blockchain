'use strict';

const assert = require('node:assert/strict');
const { readFile, mkdir, writeFile, mkdtemp } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { Readable, Writable } = require('node:stream');
const { finished } = require('node:stream/promises');
const test = require('node:test');
const { createApplication } = require('../src/server');
const { runDemo } = require('../scripts/demo');

function client(app) {
  return async function dispatch(_url, route, body) {
    const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), {
      url: route, method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json' },
    });
    const chunks = [];
    const res = new Writable({ write(chunk, encoding, done) { chunks.push(chunk); done(); } });
    res.writeHead = (code, headers) => Object.assign(res, { code, headers, headersSent: true });
    const response = finished(res);
    await app.listener(req, res);
    await response;
    const raw = Buffer.concat(chunks).toString('utf8');
    const data = res.headers['Content-Type'].startsWith('application/json') ? JSON.parse(raw) : raw;
    if (res.code >= 400) throw new Error(`${res.code} ${data.error}`);
    return data;
  };
}

async function profileOf(name) {
  const file = await readFile(path.join(__dirname, `../deploy/${name}.env`), 'utf8');
  const values = Object.fromEntries(file.trim().split(/\r?\n/).map((line) => line.split('=')));
  return { chainId: Number(values.CHAIN_ID), profile: values.LAB_PROFILE };
}

for (const target of ['aws', 'gcp']) {
  test(`${target.toUpperCase()} profile completes a 100-bet round in the local harness`, async (t) => {
    const config = await profileOf(target);
    const app = await createApplication(config);
    t.after(() => app.close());
    const { lab } = app;
    const send = client(app);
    const { deployment } = await send(null, '/health');
    assert.equal(deployment.chainId, config.chainId);
    assert.match(await send(null, '/'), /Casino Cloud Lab/);
    await assert.rejects(send(null, '/api/bet', { account: 1, number: 11, amount: '0.01' }), /Number must be an integer/);
    await assert.rejects(send(null, '/api/bet', { account: 1, number: 1, amount: '0.00001' }), /Wager below minimum/);
    const result = await runDemo(null, send);
    for (const hash of [result.contract.transactionHash, result.firstBet, result.hundredthBet, result.draw, result.claimedPrize]) {
      const receipt = await lab.provider.getTransactionReceipt(hash);
      assert.equal(receipt.status, 1);
    }
    const balance = await lab.provider.getBalance(result.contract.address);
    const reserved = await lab.contract.reservedPrizes();
    assert.equal(balance.toString(), reserved.toString());
    assert.equal(reserved.toString(), '9000000000000000');
    if (process.env.ASSIGNMENT5_RECORD_RESULTS === '1') {
      const dir = path.join(__dirname, '../results');
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, `local-${target}.json`), `${JSON.stringify({
        executionEnvironment: 'Local Node.js request handler and Ganache. Cloud VM verification pending.',
        node: process.version,
        ...result,
      }, null, 2)}\n`);
    }
  });
}

test('Reject duplicate bets and preserve a recorded wager across a restart', async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'assignment5-restart-'));
  const settings = { dataDir };
  let deployment;
  const initial = await createApplication(settings);
  try {
    const send = client(initial);
    deployment = (await send(null, '/health')).deployment;
    await send(null, '/api/bet', { account: 1, number: 2, amount: '0.0001' });
    await assert.rejects(send(null, '/api/bet', { account: 1, number: 3, amount: '0.0001' }), /One bet per account/);
  } finally {
    await initial.close();
  }
  const reopened = await createApplication(settings);
  try {
    const state = await client(reopened)(null, '/api/state');
    assert.deepEqual(state.deployment, deployment);
    assert.equal(state.bets, 1);
    assert.equal(state.pool, '0.0001');
    assert.equal(state.selection, 2);
  } finally {
    await reopened.close();
  }
});

test('A round with no winning bets rolls the full pool into the next round', async (t) => {
  const app = await createApplication({ draw: () => 10 });
  t.after(() => app.close());
  const send = client(app);
  for (let account = 1; account <= 100; account++) {
    await send(null, '/api/bet', { account, number: 1, amount: '0.0001' });
  }
  const state = await send(null, '/api/state?round=1');
  assert.equal(state.current, 2);
  assert.equal(state.bets, 0);
  assert.equal(state.result.winner, 10);
  assert.equal(state.result.winners, 0);
  assert.equal(state.result.carryover, '0.01');
  assert.equal(state.pool, '0.01');
});
