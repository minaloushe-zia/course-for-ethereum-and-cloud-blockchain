pragma solidity 0.5.1;

// Private-chain adaptation of the course Casino. All balances are test ETH.
contract CasinoLab {
    uint256 public constant BETS_PER_ROUND = 100;
    uint256 public constant minimumBet = 0.0001 ether;
    address public drawOperator;
    uint256 public currentRoundId = 1;
    uint256 public numberOfBets;
    uint256 public totalBet;
    uint256 public reservedPrizes;
    bool public awaitingRandomness;

    struct Round {
        uint256 winner;
        uint256 winners;
        uint256 prizePerWinner;
        uint256 carryover;
    }

    mapping(uint256 => Round) public completedRounds;
    mapping(uint256 => mapping(address => uint256)) public playerBetsNumber;
    mapping(uint256 => mapping(uint256 => uint256)) private numberPlayerCount;
    mapping(uint256 => mapping(address => bool)) public claimed;

    event BetPlaced(uint256 indexed roundId, address indexed player, uint256 number, uint256 amount);
    event RandomnessRequested(uint256 indexed roundId);
    event RoundSettled(uint256 indexed roundId, uint256 winner, uint256 winners, uint256 prizePerWinner, uint256 carryover);
    event PrizeClaimed(uint256 indexed roundId, address indexed player, uint256 amount);

    constructor() public {
        drawOperator = msg.sender;
    }

    function bet(uint256 number) external payable {
        require(!awaitingRandomness, "Round awaiting draw");
        require(number >= 1 && number <= 10, "Pick 1 through 10");
        require(msg.value >= minimumBet, "Wager below minimum");
        require(playerBetsNumber[currentRoundId][msg.sender] == 0, "One bet per account");
        require(totalBet + msg.value >= totalBet, "Pool overflow");

        playerBetsNumber[currentRoundId][msg.sender] = number;
        numberPlayerCount[currentRoundId][number]++;
        numberOfBets++;
        totalBet += msg.value;
        emit BetPlaced(currentRoundId, msg.sender, number, msg.value);

        if (numberOfBets == BETS_PER_ROUND) {
            awaitingRandomness = true;
            emit RandomnessRequested(currentRoundId);
        }
    }

    function settle(uint256 roundId, uint256 winner) external {
        require(msg.sender == drawOperator, "Draw operator only");
        require(awaitingRandomness && roundId == currentRoundId, "No matching pending draw");
        require(winner >= 1 && winner <= 10, "Winning number outside range");

        uint256 winners = numberPlayerCount[roundId][winner];
        uint256 share = winners == 0 ? 0 : totalBet / winners;
        uint256 reserved = share * winners;
        require(reservedPrizes + reserved >= reservedPrizes, "Prize reserve overflow");
        uint256 carryover = totalBet - reserved;
        completedRounds[roundId] = Round(winner, winners, share, carryover);
        reservedPrizes += reserved;
        totalBet = carryover;
        numberOfBets = 0;
        awaitingRandomness = false;
        currentRoundId++;
        emit RoundSettled(roundId, winner, winners, share, carryover);
    }

    function claimable(uint256 roundId, address player) public view returns (uint256) {
        Round storage round = completedRounds[roundId];
        if (round.winner == 0 || claimed[roundId][player] || playerBetsNumber[roundId][player] != round.winner) {
            return 0;
        }
        return round.prizePerWinner;
    }

    function claimPrize(uint256 roundId) external {
        uint256 prize = claimable(roundId, msg.sender);
        require(prize > 0, "No claimable prize");
        claimed[roundId][msg.sender] = true;
        reservedPrizes -= prize;
        (bool sent, ) = msg.sender.call.value(prize)("");
        require(sent, "Prize transfer failed");
        emit PrizeClaimed(roundId, msg.sender, prize);
    }
}
