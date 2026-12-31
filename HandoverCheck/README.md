# HandoverCheck

A browser-based Ethereum application for a single handover from a carrier to a dealer. Each party files its own vehicle inspection. If the carrier reports no damage and the dealer observes a scratch, the application preserves both reports. The handover closes when both assigned wallets approve the same joint document.

## Run the demo

Use Node.js 22 LTS and Python 3.10 or newer. On Windows, run `start-demo.cmd`. Or run these commands from this directory:

```sh
npm ci
python -m pip install -r requirements.txt
npm run demo
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173). The server deploys Solidity bytecode to a local Ethereum-compatible Ganache EVM and opens a case with two funded simulation wallets. Demo transactions use those local accounts and have no real ETH cost. A third, unassigned wallet is available for permission checks. The ledger and evidence persist in the ignored `.handovercheck/` folder. **New demo case** starts a fresh case while preserving the previous case and its QR proof.

### Walkthrough

1. With **Carrier wallet**, choose **Fill demo inspection**, then **Submit and sign**. The carrier reports no damage.
2. Switch to **Dealer wallet** and submit its sample inspection. The dealer reports a scratch and adds a synthetic illustration. The review screen flags the discrepancy and links to the two independent inspection documents.
3. Propose joint report **v1** with `Scratch reported at intake.` Open its verification page. Choose **Carrier wallet** and approve v1. Return to the case. It is still open.
4. Switch to **Dealer wallet** and propose **v2** with `A scratch was observed on the left front door at intake. Both original inspections are retained.` Open v2. Both approvals are pending. v1 remains available with its earlier approval and a **Superseded** status.
5. Approve **v2** with each wallet. After the first approval it stays open. After the second, it shows **Signed off by both wallets**. Open or download the final printable HTML document. Under the sample photo, use **Check a local copy** with `public/sample.png`, then with an edited copy. The check runs in the browser without uploading the selected file.
6. Scan the QR to open **that version’s verification page**. With the default loopback address, use the verification link on the demo computer. To scan from a second device on a trusted LAN, bind to `HOST=0.0.0.0` and set `PUBLIC_URL` to the computer’s LAN URL (for example `http://192.168.1.10:4173`). Allow inbound access on the local firewall if necessary. Demo signing remains restricted to the local browser. Use only the supplied fictional data.

## What v1 and v2 mean

Each version is a concrete, individually downloadable **Joint Handover Report** (HTML). v1 is its first proposed edition. v2 is a separate edition that records a revised finding and the digest of its predecessor. Each report references the two original inspection packages and their evidence. A fixed-format JSON manifest includes the exact HTML document SHA-256 and the hashes of the associated photos. The SHA-256 of that manifest is the 32-byte digest anchored by the contract. A signature transaction explicitly identifies the case, version and digest. Old versions and their approval events can still be inspected.

| Location | Contents |
| --- | --- |
| Ethereum contract | Case ID, assigned wallet addresses, inspection condition flags, manifest digests, version numbers, approval flags and audit events |
| Off-chain evidence store | Full HTML reports, JSON manifests and PNG/JPEG files |
| QR code | Verification URL with case ID, report version, expected hash, chain ID and contract address |

A verification page recomputes the manifest and document/evidence hashes and shows **match**, **changed**, or **missing**. It retrieves approval status from the Ethereum contract. This supports verification of file consistency and wallet approvals. The physical condition and legal responsibility are assessed separately. The prototype uses fictional records with public read access to shared verification links. The QR should be shared only with the intended audience if using a privately hosted demo.

## Test the prototype

```sh
npm test
```

The integration test uses the actual compiled Solidity contract on a local EVM and runs the same request handler used by the web app. It checks unassigned and duplicate actions, different inspection flags, version-specific approvals and reset, finalization, download, QR generation, exact-report link binding, changed versus missing evidence, and reopening the saved local ledger. The test prints gas from mined transaction receipts.

## Deploy via an external Ethereum RPC

The course Final Project Specification calls for Ethereum mainnet and at least two cloud blockchain platforms. Course Project Guidance states at least one cloud blockchain platform in addition to Ethereum. The local demo is verified. Mainnet and cloud deployments require funded deployment wallets, provisioned cloud endpoints and the instructor’s accepted targets. No service-payment feature is enabled for the inspection prototype.

For each authorized deployment target, set `RPC_URL`, `EXPECTED_CHAIN_ID` and a funded `DEPLOYER_PRIVATE_KEY` in your terminal or hosting secret manager, then run:

```sh
npm run deploy
```

The deploy script checks the chain ID and prints the contract address, deployment block and transaction hash. For the web service, set `RPC_URL`, `CONTRACT_ADDRESS`, `DEPLOYMENT_BLOCK` to that target’s values, `PUBLIC_URL` to its public HTTPS origin, and `HANDOVERCHECK_DATA` to a persistent off-chain volume. Run `npm start` on a host with Node and Python. Set `HOST=0.0.0.0` behind the host’s HTTPS proxy if required. Use the participants’ own wallet extension accounts on that network. The server does not need the deployment private key. Keep a separate persistent volume and deployment record for each target.

For course evidence, record the platform, chain ID, transaction and contract addresses, accessible verification URL, and one completed two-wallet sign-off per deployment. A different RPC URL for the same network is not evidence of a separate contract deployment. Project materials used: the submitted HandoverCheck proposal and presentation, the instructor’s handover feedback, Course Project Guidance, Final Project Specification, Paper Guidance, and Project Proposal Analysis Worksheet.
## December review build

Choose **Start live demo** on the local home page for a new fictional case with two matched views, a deadline, an intake 15 minutes late and one carrier approval on v1. This performs five local transactions including case creation and selects the dealer. Enter "Left front door scratch observed at intake." and choose **Propose replacement**. Wait for v2 to become active. Open the upper verification link, approve as dealer, switch to carrier and approve v2. **New demo case** still opens a blank handover.

For manual cases enter UTC times. Keep the camera angle fixed and attach one PNG or JPEG per inspection. The optional local Python classifier compares aligned grayscale views using a small synthetic training set. An alert or absence of an alert requires human review. The changed pixel fraction is not a severity score. Time checks compare self-reports, and the approximate browser/server offset includes transport delay. No clock is adjusted. No compensation is calculated.

The app checks source inspection identities, vehicle, condition, report ancestry and file integrity before signing. A direct external contract call cannot verify off-chain data. The December 8 EC2 trial used the earlier version with Ganache. The new checks have been tested locally only.

## Group 6 final-review build

Use **Start live demo**, read the paired images and the **Reported late by 15 min** result, and propose v2 with the inspector's classification and observations. Open the v2 verification link and approve with the dealer wallet. **Refresh chain status** retrieves the current approval state. Open the same link later under the carrier wallet to complete v2. Keep both QR links for the presentation: v1 preserves its original approval, and v2 records both approvals and their block times.

For external wallets, the originating browser stores a pending approval reference by network, contract, case, version, and wallet. It checks the transaction receipt after a refresh. The other wallet uses the version link to read the state directly from the contract. If a wallet cancels or replaces its transaction and the node cannot find the original, first check the wallet. The interface can then clear that local reference. Use a separate browser profile for each demo wallet when rehearsing a delayed sign-off.

Intake and deadline fields use UTC. The review displays Beijing time, separates reported arrival from server receipt and approval block times, and routes a large device offset, unusual upload delay, or late deadline registration to manual review. The photo assistant is limited to matched views. Reviewers confirm their own classification, and the manifest retains the selected classification and observations.

For a cloud rehearsal, deploy to a course-approved chain, configure the web service with the corresponding deployment details above, and store evidence in a persistent directory. Record the deployment transaction, both v2 approvals, the public QR verification URL, and the code revision. The test suite exercises the local EVM. Collect separate results for each external environment.

Run `python scripts/vision-pilot.py` to reproduce the 12 synthetic image checks and print the results as CSV.
