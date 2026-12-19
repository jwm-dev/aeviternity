# Aeviternity 4

[![Verify and publish](https://github.com/jwm-dev/aeviternity/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/jwm-dev/aeviternity/actions/workflows/ci.yml)
[Container package](https://github.com/jwm-dev/aeviternity/pkgs/container/aeviternity) · [Original course submission](https://github.com/jwm-dev/aeviternity/tree/cde327fef2062e082270e9ba3c5d6ddf75e8f537) · [Submitted report](REPORT.pdf) · [Original evidence](evidence/)

**What survives its makers?** Follow the metals of a dying star to a tidal inlet. There, a colony leaves a mineral band. A community can use the band to measure floods. If those measurements survive, a machine can learn from them. A living cargo can carry that inheritance to another star and send a better forecast home.

![A settlement on the tidal inlet in the reference history](docs/inlet-v4.png)

## Play

The first visit opens at the hot origin. The two workers keep computing while you look around. Use **Live** to catch up or **Space** to hold the camera. The strand at the bottom contains observations recorded so far. Select a mark to return to it. Use the arrow keys for individual observations or Shift plus an arrow for events.

- Click a moving grazer, colony, settlement, machine or carrier. Select **Trace its history** or click the discovery title to follow causes. Click empty space to release focus.
- Right-click or hold on the living shore and choose **Close the inlet**. Follow the second strand to compare its parent. The workers advance both histories. A comparison uses the closest earlier sample when the times differ.
- Remove the gauge keepers before and after the first record. Try isolating a population, scrambling the tide cue or losing the records. Each comparison forks a history. **Histories** lets you return or begin a different seed.
- In the orbital network, send physical cargo from a live garden. Each launch spends work, ore and living cover. Switch to **Finite view**, choose a star and predict whether a fresh signal will arrive. Silence has more than one possible cause.
- Gold filaments appear where a previously repaired habitat passes its controller onward and the recipient actually uses it after another fault. Click a repaired garden and follow the chain backward. The book opens the guide and CSV export.

![A growing network with carriers, transmissions and relayed repairs](docs/gardens-v4.png)

## Run the released image

Use Docker, Kind, kubectl and PowerShell with this repository checked out at a published main commit. Create the cluster only on a new installation. The script checks the context, loads the exact GHCR commit, preserves the existing Redis Secret and claim, applies the manifests and checks the rollouts.

```powershell
kind create cluster --name aevum  # first installation only
kubectl config use-context kind-aevum
./scripts/deploy.ps1
kubectl -n aeviternity port-forward --address 127.0.0.1 svc/aeviternity 18787:80
```

Open [the observatory](http://127.0.0.1:18787/). The assignment uses a local ClusterIP service. Keep the port forward running. The write API is intended for a trusted local lab. The optional Terraform configuration in [infra](infra/) manages the lab resource quota.

## Local development and verification

Use Node 24 and a disposable Redis 7 server. PowerShell commands below assume port 16384 is free.

```powershell
npm ci --ignore-scripts
docker run -d --name aev-dev -p 127.0.0.1:16384:6379 redis:7.4.7-alpine
$env:TEST_REDIS_ADDR = '127.0.0.1:16384'
npm run lint
npm test
node -e "require('fs').writeFileSync('dist.html',require('./app/server').bundle())"
```

Open the generated HTML directly for a standalone universe. The file runs the same simulation in the browser, stores histories locally and advances only while open. For HTTP development set `REDIS_ADDR=127.0.0.1:16384` in two terminals and run `npm start` with `ROLE=worker` in one and `ROLE=api` in the other. Open http://127.0.0.1:8080/. Redis integration tests are skipped if TEST_REDIS_ADDR is absent.

## What is computed

- [Kernel](app/kernel.js) integrates the expanding background, evolves 32 representative clouds and follows the first suitable disk into one 96 × 64 catchment. Nearby clouds exchange ejecta. The rock budget constrains which worlds can form. The inlet contains tidal gradients, inherited responses, sediment, oxygen production and sinks, grazing, teaching, food exchange and a written record.
- [Clock](app/clock.js) advances the same state through changes in scale. The predictor scores each tide before learning. Its maintenance decision compares projected wear with the cost of repair. Ship speeds are 0.005 c and signals propagate at c. Arrivals subdivide the next step. Each garden has its own stock, controller and failure history.
- [Observation](app/record.js) derives received signals and fossil evidence from that state. The full model and the observation view are both available to the player. This is an observational constraint in the game, not access control.
- [Renderer](app/web/) draws the continuous pixel-art shot. The browser replays the seed and committed inputs locally. The timeline has no authored dates for life, cities or spaceflight. Camera motion and pixel effects are illustrative.

**Scope of the model.** The hot boundary, approximate flat expansion and cooling supply the early clock. The simulated local stellar neighborhood, accelerated ecological samples, initial replicators, body plans and transition to settlement are conditional modeling choices. Seed 814 is a reference path. Seed 823 illustrates a frozen coast. The model does not infer probabilities of real life, consciousness or technological progress. Self-maintenance is observable behavior. Whether any machine has subjective experience remains open. The mantle is a metaphor for reciprocal maintenance in a finite network.

## Operations and experiments

The two stateless APIs and two competing engines share one Redis instance with append-only persistence on a PVC. A lease token gates the state, input acknowledgements, checkpoint and receipts in one Lua commit. The v4 prefix keeps earlier data separate. The latest ten checkpoints per run accelerate historical reads. Earlier states replay from the input log. Runs stop at 4,096 observations or a modeled age over 35 billion years. The lab limits stored server histories to 28. A single Redis instance remains a failure domain.

- Health and readiness are available at `/healthz` and `/ready`. Inspect `/api/status`, `/api/runs`, `/api/tape?branch=main`, `/api/state?branch=main&tick=100`, `/api/record` or `/api/csv`.
- POST JSON to `/api/fork` with `{"fromBranch":"main","tick":100,"kind":"inlet"}` once that observation exists. POST `{"seed":823}` to `/api/new` for a separate run. POST requests to `/api/intervene` issue orders. Check `/api/receipts/{id}` for acknowledgements.
- With the port forward active, run `node scripts/study.js > study.json`. The workers lease 300 jobs, covering 100 seeds in matched control, closed-inlet and scrambled-cue groups. A change is applied only when a living mat exists. The report compares the same observation count, which can correspond to different cosmic ages. The script retains all outcomes, including seeds where no treatment was possible.
- CI runs lint, unit and Redis tests, builds the container and scans it with Trivy. On main, GitHub Actions publishes the scanned artifact to GHCR under the commit SHA. The Kind rollout is a separate local step. The course report, original screenshots and evidence are retained for the previously submitted v3 revision.
