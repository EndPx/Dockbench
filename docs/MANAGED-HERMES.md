# Managed Hermes pilot

The private pilot runs one pinned Hermes container on a Docker host apart from the public HTTP workload worker. Only the configured Dockbench account can start and stop it. Its named volume is external to Compose, so stopping the container leaves configuration and sessions in place.

## Configure the pilot

1. Pull the selected Dockbench release into a fresh deployment checkout at `/opt/dockbench-hermes/repo` on the Hermes host. Install the pinned image from `deploy/hermes-pilot/compose.yaml` on that host before enabling the pilot.
2. Give the Dockbench backend a dedicated SSH identity for this host. Restrict that key to the repository's `deploy/hermes-pilot/control.sh` forced command and disable forwarding and remote shells for it. Configure the private SSH alias `dockbench-hermes-pilot` with a verified host key.
3. Set `DOCKBENCH_HERMES_OWNER_EMAIL` to the registered pilot account email and `DOCKBENCH_HERMES_SSH_CONFIG` to the absolute path of the backend's SSH configuration. Keep the key and configuration outside the repository. The public HTTP sandbox configuration does not participate in this runtime.

Open **Apps** with the pilot account. In **Deployments**, choose **Open Hermes**, then **Deploy Hermes**. The host operator can reach the container in its private terminal with `docker compose --project-name dockbench-hermes-pilot --file /opt/dockbench-hermes/repo/deploy/hermes-pilot/compose.yaml exec hermes hermes`. Configure the model provider in that private environment. Container lifecycle actions do not create a payment channel or send model requests.

## Connect the Dockbench AI Router

Create a Dockbench API key scoped to the model using the linked Privy account. In **Apps → Deployments → Open Hermes → AI Router settings**, enter the key and that model. The signed-in browser sends the current Privy access token to the private Router adapter. Apps refreshes the access token for each chat request. The adapter never receives a wallet key or a refresh token.

Stop the pilot if it is running, then deploy it from Apps. Set Hermes to the internal custom OpenAI-compatible provider, with the same Dockbench model, `http://127.0.0.1:8787/v1` as its base URL, and streaming disabled. Use text only with toolsets disabled in the CLI. The adapter includes recent complete turns that fit in Dockbench's 1,024-byte prompt limit. Each completion uses the funded Stellar Testnet channel.

## Chat from Apps

In **Apps → Deployments → Open Hermes → Hermes chat**, select a saved conversation or choose **New chat**. Saved conversations can be read when the pilot is stopped. Use **Prepare channel** in **AI payment channel** to review and approve the Stellar Testnet transactions. The same AI channel is available in Dockbench Chat. Deploy Hermes and send a message once the channel is open. When finished, use **Close and settle** in the same payment panel.

The browser uses the same Hermes session store as the terminal. The pilot accepts text messages up to 1,024 UTF-8 bytes and runs without agent tools. The Router includes recent turns that fit within the same prompt budget.

## Verify persistence

Create a test session using the pilot volume, stop Hermes from Apps, and deploy again. Confirm the new container mounts the same `dockbench-hermes-pilot-data` volume and reads back the test data. A second Dockbench account should see no pilot controls and get a 404 for lifecycle changes. Deleting the volume is a separate destructive operation.

[Hermes Docker setup](https://hermesagent.com/docs/user-guide/docker)
