---
status: accepted
date: 2026-10-06
decision-makers: the owner
---

# Docker Hub is the primary registry, and GHCR gets a copy

## Context and Problem Statement

Self-hosters install from `docker-compose.quickstart.yml`, pasted into Portainer and TrueNAS.
The image name in it is what every install pulls, and changing it breaks every upgrade. The
org's other projects publish to GHCR.

## Considered Options

| Option | Why not |
|---|---|
| `vantreeseba/engrafo` on Docker Hub, named everywhere, with the same build also pushed to `ghcr.io/cubicecho/engrafo` | Chosen |
| GHCR only | Every existing install names the Docker Hub image |

## Decision Outcome

Chosen option: "Docker Hub primary, GHCR copy", because the published compose file and the
README already name `vantreeseba/engrafo`. `.github/workflows/release.yml` pushes both;
nothing points at the GHCR copy.

### Consequences

* Good, because existing installs keep upgrading with `docker compose pull`.
* Bad, because the release needs Docker Hub secrets as well as the built-in token.
* Revisit if Docker Hub's pull limits start failing installs.
