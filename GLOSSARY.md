# Via Bridge

The web app people use to move Bitcoin and USDC between Bitcoin, Ethereum and Via, and to get test coins from the faucet.

## Language

### Transfers

**Deposit**:
A transfer from Bitcoin or Ethereum into Via.
_Avoid_: Bridge in, top-up

**Withdrawal**:
A transfer from Via back to Bitcoin or Ethereum.
_Avoid_: Bridge out, exit

**Route**:
One direction between two networks for one token, such as USDC from Ethereum to Via.
_Avoid_: Path, pair

**Recipient**:
The address that receives the funds of a **Deposit** or **Withdrawal** on the destination network.
_Avoid_: Destination address, target

**Draft**:
The amount exactly as the person typed it, before it is accepted as a number.
_Avoid_: Input value, raw amount

### USDC withdrawals

**Vault**:
The contract that holds bridged USDC. Each vault has an Ethereum side and a Via side, and comes in a standard and a yield variant.
_Avoid_: Bridge contract, pool

**Claim**:
The Ethereum transaction a person sends to collect a USDC **Withdrawal** from its **Vault**.
_Avoid_: Finalize, execute, redeem

**Claimable**:
A USDC **Withdrawal** the bridge reports ready for a **Claim** and the **Vault** still reports unclaimed.
_Avoid_: Ready, finalizable

**Claimed**:
A USDC **Withdrawal** with a matching **Claim** event from its **Vault**. The amount transferred can round down to zero.
_Avoid_: Finalized, completed, done

**Relayed**:
A USDC **Withdrawal** that the bridge has delivered to its **Vault** on Ethereum. It comes before the **Claim**: a relayed withdrawal is not yet **Claimed**.
_Avoid_: Executed, bridged

**Withdrawal key**:
What identifies one USDC **Withdrawal**: the destination network, the **Vault** and the payload hash.
_Avoid_: Withdrawal id, nonce

### Bitcoin withdrawals

**Payout**:
The Bitcoin transaction that pays a Bitcoin **Withdrawal** to its **Recipient**.
_Avoid_: Settlement, release
