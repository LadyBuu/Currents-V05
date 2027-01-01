# Currents V05

Currents is a local-first, browser-based world simulation manager: characters, families, households, settlements, government, economy, education, religion and historical event processing, all stored client-side.

## Run

Open `index.html` in a browser, or deploy as a static site (a service worker provides offline shell caching).

## Documentation

All maintained documentation lives under [`docs/`](docs/README.md):

- Start with the [documentation index](docs/README.md)
- Current work orders and priorities: [repository audit action plan](docs/repository-audit-action-plan.md)
- Active unresolved work: [maintenance backlog](docs/maintenance-backlog.md)

## Development

- Node regression suite: `npm ci && npm test` (Node `20.20.2`, see `.nvmrc`)
- Browser regression suite: `npm run test:browser` (Playwright Chromium)
- Script load order contract: [docs/reference/load-order.txt](docs/reference/load-order.txt)

The `docs/archive/quarantine/no-touch/` directory holds quarantined legacy files kept for reference only. They are not part of the running application and must not be imported.
