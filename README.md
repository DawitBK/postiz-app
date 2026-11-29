# The engine

The part of DCC that talks to the social networks: it publishes and schedules, reads comments and messages, hides, deletes and blocks, takes a post down, and says which networks have their developer app set up. It is DCC's own code in its own repository (`DawitBK/postiz-app`), cloned at `operational-engine/postiz-app` in the DCC workspace, with the same rules and CI as DCC (see `CLAUDE.md`). It started from Postiz (AGPL-3.0, see `LICENSE`).

In the DCC repository: what we added and where it is proven (`operational-engine/CUSTOMIZATIONS.md`), how DCC reaches it (`docs/engine/POSTIZ-INTEGRATION.md`, `docs/engine/FORK-INBOX-API.md`), plugging in the developer apps (`docs/engine/DEVELOPER-APPS-PLUG-IN.md`), running it on a developer computer (`operational-engine/README.md`, `compose.postiz.yml`), taking in a new upstream release (`operational-engine/UPGRADES.md`).

```
pnpm install --frozen-lockfile
pnpm test            # our specs
pnpm run build       # the three apps, the same step the image runs (also the type-check)
```
