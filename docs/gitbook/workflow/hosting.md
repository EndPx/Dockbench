# Deploy a Container

1. Open [Apps](https://dockbench.endpx.workers.dev/dashboard/apps) and paste a supported public Linux amd64 image into **Public registry image**.
2. Select **Prepare channel**, review the reserve, and approve the displayed Testnet transactions.
3. Select **Deploy image**. When the HTTP readiness check succeeds, open **Open container preview**.
4. Select **Stop and settle**, then open **View Testnet settlement** to check running time, payout, and refund.

The pilot charges **1 MOCKUSDC per 24 hours**, prorated by whole running seconds after readiness. It allows up to **30 minutes** per run. An image must fit the runtime limits and expose a supported HTTP port. [Runtime and image limits](https://github.com/EndPx/Dockbench/blob/main/docs/CONTAINER-HOSTING-MPP.md)

![Apps showing the public image form and a confirmed Testnet settlement](https://dockbench.endpx.workers.dev/assets/dockbench/hosting-light.png)
