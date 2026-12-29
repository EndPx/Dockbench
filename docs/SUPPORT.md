# Dockbench support tickets

Signed-in users create a ticket from **Support → Create ticket**. My tickets shows their current status and the most recent operator note. **Refresh status** reads the current record from the server. The states are **Open**, **In progress**, and **Resolved**. A resolved issue that returns needs a new ticket.

## Operator workflow

Use the existing Starfruit service account and its database environment file. The following shell function runs the CLI as the Dockbench service account. It passes the environment file to systemd without printing its contents.

```bash
support_tickets() {
  sudo -n -u dockbench-review env XDG_RUNTIME_DIR=/run/user/1003 \
    systemd-run --user --wait --pipe --collect \
    --property=EnvironmentFile=/srv/dockbench/.config/dockbench/api.env \
    /srv/dockbench/.local/lib/dockbench/current/dockbench-api support-tickets "$@"
}

support_tickets list
support_tickets show TICKET_ID
support_tickets status TICKET_ID in_progress 'Checking the deployment preview.'
support_tickets status TICKET_ID resolved 'The deployment preview is available again.'
```

The note is visible to the ticket owner. Use a customer-facing message and omit credentials or other account data. The list shows up to 100 unresolved tickets, newest first. Use the full ID for an update.

## API and release

- The signed-in dashboard uses `GET /api/support/tickets`, `POST /api/support/tickets`, and `GET /api/support/tickets/{id}`. Create requests require an idempotency key. The public API scopes each route to the signed-in account.
- Migration `010.sql` creates the tickets table. During an application rollback, retain the additive migration and its data so the current tickets remain available after restoration.
