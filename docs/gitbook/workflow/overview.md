# Overview

An account starts in the Dockbench workspace. Faucet prepares the wallet. Hosting and AI Router open separate Stellar MPP Session channels, then each session settles on Stellar Testnet when closed.

```mermaid
flowchart TB
    Wallet["Set up the Testnet wallet in Faucet"] --> Router["Fund the AI Router channel"]
    Wallet --> Hosting["Fund the Container Hosting channel"]
    Router --> Tokens["Send a prompt and meter tokens"]
    Hosting --> Runtime["Deploy an HTTP image and meter running seconds"]
    Tokens --> CloseAI["Close and settle AI"]
    Runtime --> CloseHosting["Stop and settle Hosting"]
    CloseAI --> Receipt["Verify that channel's payout and refund"]
    CloseHosting --> Receipt
```

Start with [wallet setup](wallet.md), then choose [Hosting](hosting.md) or [AI Router](ai-router.md). Use [settlement](settlement.md) to check what the recipient and funding wallet received.
