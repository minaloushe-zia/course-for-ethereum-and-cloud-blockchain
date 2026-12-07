'use strict';

const assert = require('node:assert/strict');

async function request(baseUrl, route, body) {
  const response = await fetch(new URL(route, baseUrl), {
    method: body ? 'POST' : 'GET',
    ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(15_000),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(`${response.status} ${result.error || route}`);
  return result;
}

async function runDemo(baseUrl, send = request) {
  const initial = await send(baseUrl, '/api/state');
  assert.equal(initial.bets, 0, 'Use a fresh round with no bets');
  assert.equal(Number(initial.pool), 0, 'The round already contains a rollover');
  const { current: round, minimumBet } = initial;
  let firstBet;
  let lastBet;
  for (let account = 1; account <= 100; account++) {
    lastBet = await send(baseUrl, '/api/bet', { account, number: (account - 1) % 10 + 1, amount: minimumBet });
    if (account === 1) firstBet = lastBet;
    if (account < 100) assert.equal(lastBet.draw, null);
    if (account === 99) {
      const beforeDraw = await send(baseUrl, '/api/state');
      assert.equal(beforeDraw.bets, 99);
      assert.equal(beforeDraw.current, round);
    }
  }
  assert.equal(lastBet.draw.round, round);
  const winner = lastBet.draw.winner;
  const claimRoute = `/api/state?account=${winner}&round=${round}`;
  const settled = await send(baseUrl, claimRoute);
  assert.equal(settled.current, round + 1);
  assert.equal(settled.bets, 0);
  assert.equal(settled.result.winner, winner);
  assert.equal(settled.result.winners, 10);
  assert.equal(settled.result.prizePerWinner, '0.001');
  assert.equal(settled.claimable, '0.001');
  const claim = await send(baseUrl, '/api/claim', { account: winner, round });
  assert.equal((await send(baseUrl, claimRoute)).claimable, '0.0');
  await assert.rejects(send(baseUrl, '/api/claim', { account: winner, round }), /No claimable prize/);
  return {
    capturedAt: new Date().toISOString(),
    profile: settled.profile,
    chainId: settled.chainId,
    contract: settled.deployment,
    round, acceptedBets: 100, winningNumber: winner, winningAccounts: 10,
    awardedTestEthPerWinner: settled.result.prizePerWinner, carryoverTestEth: settled.result.carryover,
    firstBet: firstBet.hash, hundredthBet: lastBet.hash, draw: lastBet.draw.hash,
    claimedPrize: claim.hash, nextRound: settled.current, duplicateClaimRejected: true,
  };
}

if (require.main === module) {
  runDemo(process.argv[2] || 'http://127.0.0.1:8080').then((result) => {
    console.log(JSON.stringify(result, null, 2));
  }).catch((error) => { console.error(error); process.exitCode = 1; });
}

module.exports = { request, runDemo };
