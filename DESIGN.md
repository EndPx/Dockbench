# Dockbench design rules

## Product

Dockbench is a developer workspace for AI inference and metered containers. A new visitor should understand both capabilities and reach one sign-in flow. A signed-in user should find the next action, understand when usage becomes billable, and trace completed payments to a receipt. The demo uses Stellar Testnet. Hosting is currently a pilot.

## Reference and identity

The [SumoPod guide](https://docs.sumopod.com/introduction) informs service-first navigation, compact controls, and a visible deployment summary before the primary action. The [SumoPod homepage](https://sumopod.com/) informs the progression from a short product statement to a workspace entry point. Dockbench uses its own content, wordmark, component proportions, and slate-blue dark palette drawn from the Dockbench mark. The landing opens with a left-aligned headline and a compact two-row service index. Those rows explain the actual meter units and are not a live status feed.

## Foundations

| Token | Dark | Light | Role |
| --- | --- | --- | --- |
| Canvas | `#151b26` | `#edf3f1` | Main workspace |
| Rail | `#182130` | `#f2f7f5` | Sidebar and top bar |
| Surface | `#1e2838` | `#ffffff` | Forms, cards, dialogs |
| Divider | `#39485f` | `#bdcfca` | Structural boundaries |
| Text | `#edf2f9` | `#172a2a` | Main copy and values |
| Muted | `#aebbd0` | `#496260` | Supporting labels |
| Action | `#9fb4db` | `#205e54` | Primary action and focus |
| Action ink | `#172139` | `#ffffff` | Label on the action fill |

Use Segoe UI with system fallbacks. The landing headline is 36–64 px. Workspace titles are 24–32 px. Section headings are 16–20 px and body text is 14–16 px. Use monospace only for code, addresses and API values. Use tabular figures for amounts, metered units and ledger values.

Spacing uses 4, 8, 12, 16, 24, 32 and 48 px. Panels have 12 px radius. Secondary controls have a neutral surface. Make the selected navigation row distinguishable by a background, weight, and left indicator. Public landing and sign-in are dark. The workspace supports system, dark and light modes. Keep dark surfaces desaturated and reserve the softer logo blue for actions, focus and the selected navigation indicator. Use semantic colors for status feedback.

## Screen composition

- **Landing.** Header with Dockbench, services and a single workspace entry. Headline and primary action on the left. A compact service index on the right explains AI tokens and running container seconds. Follow with two service summaries. Do not add testimonial, decorative badge, or fabricated uptime.
- **Sign in.** Keep the centered Dockbench card and its `Continue with Privy` action. The official Privy dialog handles Email, Google, and wallet sign-in. One page serves returning and new users. Legacy sign-in remains a recovery path for existing accounts.
- **Workspace.** One persistent rail groups Workspace, AI and Account. Overview begins with real balance, runtime and activity. Apps places the hosting action by its current state. Chat keeps the composer and its payment method together. Usage presents receipts with amount, unit, network, and explorer link. Preserve existing routes and identity boundaries.
- **Apps.** Keep the Testnet hosting panel distinct from the deployments list. Put the list refresh next to the deployment count. Name the catalog entry **Browse templates**, and label self-hosted configuration and downloads by the action they perform.
- **Chat.** Place **Payment method** immediately above the active chat surface. Identify the sandbox debit or Testnet channel in that control. Keep the selected model and **Send** in the composer, with **Top up** in the page header. On mobile, stack payment controls and keep the conversation within the workspace.
- **Faucet.** Open the same modal from the header and Stellar wallet cards. Use the dashboard theme, a wallet summary and one primary action for the current Testnet step. Keep the address readable on mobile and return focus to the initiating button on close.
- **Payments.** Put deposit, tariff, units and test network before confirmation. A pending signature, service start and confirmed settlement are separate states. Use a dedicated receipt panel with labeled billable units, payout, and refund. Use secondary link buttons for previews and explorer receipts, indicate external destinations with an icon, and keep inline recovery links visibly underlined.

## States and responsive checks

| State | Required UI |
| --- | --- |
| Loading | Keep the shell stable and announce the action in progress |
| Empty | Show a concrete next action or explain when data will exist |
| Pilot or unavailable | Show current access scope beside the relevant feature |
| Error | State the failed action and offer a safe retry when available |
| Confirmed | Show the verified result and its receipt when applicable |

At 1280 px the landing uses two columns and the workspace keeps a fixed-width rail. Below 800 px the rail becomes the existing drawer. At 390 px the landing service index follows the primary action, and the sign-in card fits with side padding. Scroll long tables inside their region. Mobile primary targets are at least 44 px. Normal text contrast targets WCAG AA at 4.5:1. Keyboard focus is visible, and reduced-motion preferences are respected.

Verify the production landing, login modal, and signed-in Overview, Apps and Chat at desktop and mobile widths. Verify the actual network and receipt states before applying semantic colors.
