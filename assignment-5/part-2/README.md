# Assignment 5 Part II Casino Cloud Lab

This submission uses the AWS EC2 deployment and local Ganache verification described in the [report](Part_II_Report.md). The DApp is a classroom simulation with test ETH. The EC2 instance was stopped after verification. The steps below reproduce the demo locally or on EC2.

## Run locally

Use Node.js 22 or later and npm.

```sh
npm ci
npm test
npm start
```

Open `http://127.0.0.1:8080`. Choose a demo account, select a number from 1 to 10, and submit a wager of at least `0.0001` test ETH. The app shows each submitted transaction hash. Once the 100th distinct account has bet, the server sends a draw transaction. Winners can claim from the results panel. To run a full round automatically, leave the server running and run the following command from a second terminal on an empty round.

```sh
npm run demo -- http://127.0.0.1:8080
```

The demo places one bet from each of 100 accounts, with 10 betting on each number. It records the deployment, first bet, 100th bet, draw and claim hashes. It verifies that the draw occurs at the threshold, the round advances, and a duplicate claim is rejected. The prize pool is `0.01` test ETH, with `0.001` test ETH due to each of 10 winners.

`npm start` uses an ephemeral chain by default. To keep state across restarts with a native Node process, set `DATA_DIR` to a writable directory. Docker Compose uses a named volume for the EC2 chain.

## Reproduce the AWS EC2 deployment

Use a Linux EC2 instance with Docker Engine and the Docker Compose plugin installed. The instance builds the image from the pinned npm dependencies and needs outbound access to the image and package registries. Leave the application port closed to inbound traffic. Only authorized operators should have SSH access to the demo and its synthetic accounts.

The `deploy/aws.env` settings select private chain ID `31338` and loopback port `8085`.

Copy the project from your computer using your existing EC2 SSH connection.

```sh
scp -r part-2 USER@EC2_HOST:~/
```

Run on the EC2 instance, from `~/part-2`.

```sh
docker compose --env-file deploy/aws.env up -d --build --wait
curl --fail --silent http://127.0.0.1:8085/health
```

On your computer, use the username and host for your existing EC2 SSH connection. Keep the tunnel open in its own terminal.

```sh
ssh -N -L 8085:127.0.0.1:8085 USER@EC2_HOST
```

Open `http://127.0.0.1:8085`. With Node.js available on your computer, record a complete round from an empty state.

```sh
node scripts/demo.js http://127.0.0.1:8085 > aws-cloud-run.json
```

## Evidence

- [AWS EC2 run](results/aws-cloud-run.json) records the deployment, completed round, successful prize claim, and duplicate-claim rejection on the private chain in Ohio (`us-east-2`).
- [Local Ganache run](results/local-aws.json) records the same workflow executed locally using the AWS configuration.

## Design and source

The [course Casino](https://github.com/minaloushe-zia/course-for-ethereum-and-cloud-blockchain/blob/main/assignment-2/contracts/Casino.sol) adapts the [assigned tutorial](https://medium.com/ethereum-developers/the-ultimate-end-to-end-tutorial-to-create-and-deploy-a-fully-descentralized-dapp-in-ethereum-18f0cf6d7e0e). This port preserves its 100-bet threshold, single bet per address, equal shares, round-specific claims, and rollover of unallocated amounts. It uses a course-only Ganache chain and a trusted draw process. The 100th bet creates an on-chain draw request, the service samples a number from 1 to 10 using Node.js `crypto.randomInt`, and the designated operator submits a settlement transaction. The browser uses the lab’s pre-funded test accounts through a limited HTTP gateway. Oracle proof verification and browser-wallet integration are outside this private-chain implementation.

See the provider instructions for [EC2 SSH](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/connect-to-linux-instance.html) and [Compose networking](https://docs.docker.com/compose/how-tos/networking/).
