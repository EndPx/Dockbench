# Overview

Dockbench is a developer workspace for temporary HTTP containers and metered AI inference. You can run a smoke test against a private container preview, then use an AI model to interpret the response. Each service has its own usage record and Stellar Testnet settlement.

**Container Hosting** measures the seconds a supported public image runs after its HTTP preview is ready. **AI Router** measures input and output tokens when you send a prompt through Chat or the OpenAI-compatible API. Both use a prefunded Stellar MPP Session channel, with a separate reserve for each service.

Start with the [workflow](../workflow/overview.md) or go straight to [Getting Started](../using/getting-started.md).
