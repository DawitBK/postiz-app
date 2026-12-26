# The engine (DawitBK/postiz-app): read the DCC `CLAUDE.md` first; it is binding here too

This is **DCC's own engine code**, in its own repository `DawitBK/postiz-app`, cloned at `operational-engine/postiz-app` inside the DCC workspace, in the same way GMS and DMS are repositories of their own checked out inside the company repository. It started from Postiz (AGPL-3.0; the pinned release is in DCC's `operational-engine/VERSION`) and is ours to change. It is not an outside project: the same rules, reviews, CI and safe practices apply as to DCC. What is done in the clone is pushed to this remote; what is pulled from it is treated as a change (`node scripts/engine/engine-repo.mjs` in DCC does `status`, `sync`, `push`, `pin` and `image`).

**Binding, from DCC:** work on a branch from `postiz-develop`; open a pull request into `postiz-develop`; CI must be green; never push to `postiz-develop` or `main` directly; never force-push or rewrite shared history or skip hooks; never commit a secret, a key, a real person's data or a real `.env`; never delete, skip or weaken a test to make it pass; no assistant or AI names in commits or pull requests; never edit a database migration that is already merged.

## What it is for

It carries out what DCC has approved: publish and schedule to the social networks, read their comments and messages, hide, delete and block, take a post down, and report which networks have their developer app set up. DCC is the authority on approvals; this code never decides what may be published. DCC reaches it only through `portal/engine-client`.

## Our additions (keep them generic and tested)

Practice network provider, unified inbox readers, engine-administrator sign-in through the Group SSO (PKCE), `actions/` (moderation and take-down per network family), `provider-apps.ts` (developer-app readiness), and the public-API routes that expose them. The list with the pull request of each is DCC's `operational-engine/CUSTOMIZATIONS.md`. A new network action goes in its own actions class behind `NetworkActions`; a new reader behind `InboxReader`; both need a spec that mocks the network and checks the exact request.

## Commands (from the repository root; pnpm only)

| What | Command |
| ---- | ------- |
| Install | `pnpm install --frozen-lockfile` |
| Our specs | `pnpm test` |
| Build everything the image runs (also the type-check) | `pnpm run build` |
| Secrets scan | `node scripts/security/scan-secrets.mjs` |
| Audit | `node scripts/security/audit.mjs` (must pass; accepted findings and their review dates: `scripts/security/audit-exceptions.json`) |
| Build the image | `docker build -f Dockerfile.dev --build-arg NEXT_PUBLIC_VERSION=<tag> -t dcc-postiz:<tag> .` |

CI (`.github/workflows/ci.yml`) runs on every pull request: job `verify` (frozen install, specs, build) and job `security` (audit and secrets). A change is not done until both are green. A merged change is then pinned in DCC (`operational-engine/ENGINE-PIN`) by a DCC pull request.

## Conventions that still hold (from the code we started with)

- Backend layers: DTO, Controller, Service, Repository, with no shortcuts; most logic lives in `libraries/`. Never raw SQL: Prisma only.
- Code must stay generic: a network's own rules never appear in generic code. Add a method to the provider or actions interface and implement it in that network's class.
- Never return a raw Prisma row of a model that holds credentials (`Integration`, `User`). Select the fields the caller needs.
- Before changing a shared service's `select` or return shape, find every consumer (frontend, public API, orchestrator, webhooks).
- Workflow files and activity parameters that already run cannot change (it fails running workflows): add a new versioned workflow or activity instead.
- Frontend: SWR for fetching, one hook per request, native components, Tailwind tokens as in `apps/frontend/src/app/`.
- A change to a stored value's meaning or format needs a migration and Dawit's review.

## Never

Never put a real key, token or password here; the engine reads its settings from the environment (DCC's `operational-engine/postiz.env.example`). Never open registration (`DISABLE_REGISTRATION` stays true). Never let DCC users reach the engine's own web address except the engine administrators.
