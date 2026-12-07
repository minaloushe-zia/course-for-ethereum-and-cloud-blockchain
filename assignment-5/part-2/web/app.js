'use strict';

const byId = (id) => document.getElementById(id);
const account = byId('account');
const inspect = byId('inspect');
const status = byId('status');
const betForm = byId('bet-form');
const betButton = byId('bet-button');
const claimButton = byId('claim-button');
let active = false;
let refreshing = false;
let state;

for (let index = 1; index <= 100; index++) account.add(new Option(`Account ${index}`, index));
for (let index = 1; index <= 10; index++) {
  const label = document.createElement('label');
  const input = document.createElement('input');
  input.type = 'radio';
  input.name = 'number';
  input.value = index;
  input.checked = index === 1;
  label.append(input, String(index));
  byId('numbers').append(label);
}

async function request(route, body) {
  const response = await fetch(route, body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  } : { cache: 'no-store' });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function controls() {
  betButton.disabled = active || !state || state.pendingDraw || Boolean(state.selection);
  claimButton.disabled = active || !state || Number(state.claimable) === 0;
  account.disabled = active;
  inspect.disabled = active;
}

async function refresh() {
  const query = new URLSearchParams({ account: account.value });
  if (inspect.value) query.set('round', inspect.value);
  const next = await request(`/api/state?${query}`);
  if (query.get('account') !== account.value || (query.get('round') || '') !== inspect.value) return;
  state = next;
  byId('network').textContent = `${state.profile} · Private chain ${state.chainId}`;
  byId('round').textContent = state.current;
  byId('bets').textContent = `${state.bets} / ${state.capacity}`;
  byId('pool').textContent = `${state.pool} ETH`;
  byId('progress').value = state.bets;
  inspect.max = state.current;
  byId('selection').textContent = state.pendingDraw ? 'The round is closed while the draw is pending.' :
    state.selection ? `This account picked ${state.selection} in round ${state.current}.` : `Minimum wager ${state.minimumBet} test ETH.`;
  byId('result').textContent = state.result ?
    `Round ${state.roundToInspect} drew ${state.result.winner}. ${state.result.winners} winning accounts, ${state.result.prizePerWinner} test ETH per winner.` :
    `Round ${state.roundToInspect} has no recorded draw yet.`;
  byId('prize').textContent = `Claimable by this account: ${state.claimable} test ETH.`;
  byId('contract').textContent = `Contract ${state.deployment.address}`;
  controls();
}

async function poll() {
  if (active || refreshing) return;
  refreshing = true;
  try { await refresh(); }
  catch (error) { state = null; status.textContent = error.message; controls(); }
  finally { refreshing = false; }
}

async function submit(route, body) {
  if (active) return;
  active = true;
  controls();
  status.textContent = 'Waiting for the private-chain receipt…';
  try {
    const receipt = await request(route, { account: Number(account.value), ...body });
    status.textContent = `Transaction confirmed in block ${receipt.block}. ${receipt.hash}`;
    await refresh();
  } catch (error) { status.textContent = error.message; }
  finally { active = false; controls(); }
}

function changeAccountOrRound() { state = null; controls(); poll(); }
account.addEventListener('change', changeAccountOrRound);
inspect.addEventListener('change', changeAccountOrRound);
betForm.addEventListener('submit', (event) => {
  event.preventDefault();
  submit('/api/bet', { number: Number(new FormData(betForm).get('number')), amount: byId('amount').value });
});
claimButton.addEventListener('click', () => submit('/api/claim', { round: state.roundToInspect }));
poll();
setInterval(poll, 2500);
