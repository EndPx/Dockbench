# Frequently Asked Questions

### Which container images can I use?

The Hosting pilot accepts supported public Linux amd64 images from Docker Hub, GHCR, and Quay. Check the [runtime limits](https://github.com/EndPx/Dockbench/blob/main/docs/CONTAINER-HOSTING-MPP.md#boundaries) before funding the channel.

### When does runtime billing start?

After the container passes its HTTP readiness check and the private preview is ready. Closing the channel settles the charge for the measured seconds.

### Can I verify a receipt without deploying?

Yes. The [recorded receipts](../workflow/settlement.md) open confirmed Stellar Testnet transactions.

### Can I run Hermes on Dockbench?

The current Hermes template runs on your Docker host. It uses an interactive setup and a named volume for configuration and sessions. See [App Templates](templates.md).
