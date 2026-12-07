# Assignment 5 Part II

## Deployment scope

Following the assignment clarification that a single free cloud deployment or a local implementation is sufficient, I deployed the Casino DApp on one AWS EC2 instance marked Free Tier eligible. I also ran the DApp locally on Ganache to verify the workflow. AWS EC2 is the only cloud deployment for this submission.

## Cloud blockchain offerings

| Provider | Offering reviewed | Relevance to the Casino DApp |
| --- | --- | --- |
| AWS | Amazon Managed Blockchain offers managed access to Ethereum and other supported networks. AWS stopped accepting new customers on October 29, 2026. [1] | Use EC2 to run the lab’s own Ethereum-compatible chain and web service. [2] |
| IBM | IBM replaced IBM Blockchain Platform Software Edition with IBM Support for Hyperledger Fabric. [3] | Fabric uses chaincode and a different transaction model. Using Fabric would require redesigning the Solidity application. |
| Oracle | Oracle Blockchain Platform on OCI is a managed Fabric-based service. Its tutorials cover deploying chaincode. Oracle also offers an Enterprise Edition with support for Hyperledger Besu. [4, 5] | The Fabric tutorials illustrate a permissioned alternative. Besu is an EVM-compatible alternative. |
| Google Cloud | Blockchain RPC provides a managed interface to supported public networks. Google also documents a migration path for legacy Blockchain Node Engine customers. [6, 7] | A Compute Engine VM could host the same private-chain software. [8] |
| Microsoft Azure | Azure Blockchain Service was retired. Azure Confidential Ledger offers a managed append-only ledger for audit records. [9, 10] | An Azure VM could host an EVM test network. Azure Confidential Ledger serves a different application model. |

## Application port

I used the course repository’s earlier Casino adaptation as the baseline for the port. The `CasinoLab` contract accepts one wager per account in each round, with a valid number from 1 to 10. A draw is requested at 100 accepted bets. Winners claim equal shares of the pool. Any amount left after allocating prizes rolls into the next round, including the full pool when nobody picked the winning number. Claims stay associated with their original rounds. [11]

The EC2 deployment runs the Node.js service and a persistent private Ganache chain in a Docker container. The service serves the web interface and signs transactions for pre-funded demo accounts. The draw operator samples an integer from 1 to 10 and submits it in a separate transaction. The contract verifies that the caller is the configured operator and that the current round is ready to settle. This design uses a trusted draw operator and test ETH.

The EC2 deployment uses chain ID `31338`. Docker maps the web service to port `8085` on the instance’s loopback interface. The tester accesses it through an SSH tunnel.

## Verification and deployment status

| Environment | Verification evidence |
| --- | --- |
| AWS EC2 in Ohio (`us-east-2`) | [Cloud deployment and 100-bet run](results/aws-cloud-run.json) |
| Local Node.js and Ganache | [Local 100-bet run using the AWS configuration](results/local-aws.json) |

The local verification exercised the same request handler used by the HTTP server and executed transactions on Ganache. The demo placed 100 equal wagers across the ten possible numbers. The contract settled the round after accepting all 100 bets, with 10 winners entitled to `0.001` test ETH each from a `0.01` test ETH pool. The demo claimed one prize, verified that a second claim was rejected, and recorded the transaction hashes. Other local tests covered duplicate bets, persistence across a restart and rollover when a round had no winners.

### AWS EC2 deployment

On December 6, 2026 at 10:26:08 UTC, the DApp completed a full round on an AWS EC2 `t3.small` instance in Ohio (`us-east-2`), on private chain `31338`. Round 1 accepted 100 wagers. Number 2 won, with 10 winning accounts entitled to `0.001` test ETH each. One prize was claimed, a duplicate claim was rejected, and round 2 opened.

The contract address was `0xec1f0DAC5B2C1D9930Db9df1D5c18020c8E46790`. The evidence file records hashes for contract deployment, the first and 100th wagers, the draw and the successful prize claim. I stopped the EC2 instance after verification. The local instructions in the [README](README.md) can be used to reproduce the demo.

## References

1. [AWS, Amazon Managed Blockchain service information](https://aws.amazon.com/managed-blockchain/)
2. [AWS, Connect to an EC2 Linux instance using SSH](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/connect-to-linux-instance.html)
3. [IBM, Blockchain component overview and Software Edition replacement](https://www.ibm.com/docs/en/blockchain-platform/2.5.4?topic=254-blockchain-component-overview)
4. [Oracle, Blockchain Platform tutorials](https://docs.oracle.com/en/cloud/paas/blockchain-cloud/tutorials-oci.html)
5. [Oracle, Blockchain Platform Enterprise Edition](https://www.oracle.com/blockchain/cloud-platform-enterprise-edition/)
6. [Google Cloud, Blockchain RPC quickstart](https://docs.cloud.google.com/blockchain-rpc/docs/quickstart)
7. [Google Cloud, Blockchain Node Engine migration](https://docs.cloud.google.com/blockchain-node-engine/docs/migrate-to-quicknode)
8. [Google Cloud, Connect to Linux VMs using IAP](https://docs.cloud.google.com/compute/docs/connect/ssh-using-iap)
9. [Microsoft, Azure Blockchain Service migration guide](https://github.com/Azure-Samples/blockchain/blob/master/abs/migration-guide.md)
10. [Microsoft, Azure Confidential Ledger overview](https://learn.microsoft.com/en-us/azure/confidential-ledger/overview)
11. [Course repository, Assignment 2 Casino contract](https://github.com/minaloushe-zia/course-for-ethereum-and-cloud-blockchain/blob/main/assignment-2/contracts/Casino.sol)
