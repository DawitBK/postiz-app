## What kind of change is this, and why?

<!-- Type, the area it touches (provider, actions, inbox, public API, auth, frontend, orchestrator), and what concretely changed and where. Then why. Link the DCC issue. -->

## Impact

- [ ] Public API changed (routes, answers) — `docs/engine/FORK-INBOX-API.md` in DCC updated and `portal/engine-client` told
- [ ] Database change — migration added (never edit a merged one); existing rows considered
- [ ] Security impact (auth, tokens, credentials, what a route may return): <!-- none / describe -->
- [ ] New environment variable — DCC's `operational-engine/postiz.env.example` and `compose.postiz.yml` updated
- [ ] Dependency added or changed — `pnpm audit --prod --audit-level=high` is clean

## Testing evidence

<!-- Commands you ran and what you saw. A network action or reader needs a spec that mocks the network and checks the exact request. "It builds" is not testing. -->

## QA

<!-- Numbered steps a reviewer can follow without asking you anything: setup, action, expected result. -->

1. [ ]

## Checklist

- [ ] CI is green (`verify`, `security`)
- [ ] Tests added or updated for the behaviour I changed
- [ ] No secrets, real personal data or real company data in the diff
- [ ] After the merge: DCC's `operational-engine/ENGINE-PIN` is updated by a DCC pull request
