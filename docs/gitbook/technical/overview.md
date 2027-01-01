# Overview

The React dashboard gives users access to Apps, Chat, and usage records. The Go API binds requests to the account and routes each service to its own Stellar MPP Session logic. Privy handles sign-in and wallet approval. A Docker workload worker runs supported HTTP images, and the AI Router calls the model provider.

```mermaid
flowchart TB
    Dashboard["React dashboard"]
    Privy["Privy identity and wallet consent"]
    API["Dockbench Go API"]
    Docker["Docker HTTP workload worker"]
    AI["AI provider"]
    Records["PostgreSQL service records and runtime journal"]
    Stellar["Stellar Testnet payment channels"]
    Dashboard --> API
    Dashboard --> Privy
    Privy --> API
    API --> Docker
    API --> AI
    API --> Records
    API --> Stellar
```

[Onchain and offchain data](data.md) explains what each record proves. [API and access](api.md) lists the supported entry points and credential boundaries.
