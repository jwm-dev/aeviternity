# Aeviternity

[![Verify and publish](https://github.com/jwm-dev/aeviternity/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/jwm-dev/aeviternity/actions/workflows/ci.yml)
[Technical report (PDF)](REPORT.pdf) · [Milestone evidence](evidence/) · [Pull request #1](https://github.com/jwm-dev/aeviternity/pull/1) · [Container package](https://github.com/jwm-dev/aeviternity/pkgs/container/aeviternity)

Aeviternity is a distributed multi-scale simulation that runs on Kubernetes and Redis. Instead of scrubbing through a fixed historical animation, the simulation begins at `t = 0` in a hot, uniform universe and advances across real dynamical thresholds—cosmic cooling, galactic metallicity enrichment and supernova sterilization, autocatalytic reaction closure, replication error thresholds, spatial cooperation, predictive control, cumulative culture, and light-cone-delayed interstellar percolation. Every regime is reversible, forkable into counterfactual branches, and observable either directly or through a biased **Aevum Record** lens.

![Aeviternity full-bleed pixel-art spiral galaxy showing connected starfaring worlds](docs/observatory.png)

## Architecture

- **`app/kernel.js`** implements one deterministic JSON state (`aevum-kernel/2.0`, ~15–40 KB per checkpoint) using keyed hashing so paired forks share identical cosmic, supernova, and weather draws.
- **`app/clock.js`** runs an adaptive cosmological step together with an Equation-Free multiscale loop: the focal star system steps as a spatial `8×8` watershed basin while the other 63 wells step coarsely, with periodic overlap validation printed as `Eq-Free drift`.
- **`app/record.js`** filters live state into what a finite observer can detect—recombination fog, particle horizon, inverse-square technosignature decay, and Signor–Lipps preservation bias.
- **`app/store.js` & `app/server.js`** separate two stateless HTTP API replicas from two lease-holding worker pods. Lua scripts fence every Redis commit by random lease token, retain immutable command receipts, store clickable checkpoints for historical forks, and drain a parallel `24×3` batch-study queue across workers.
- **`app/web/`** renders a full-bleed sunlit pixel-art viewport (`image-rendering: pixelated`) driven by a horizontal **Era Timeline** (**Genesis → Stars → Oceans → Spark → Life → Tribes → Cities → Apex**) with one narrative line above the track and zero sidebars, drawers, tables, or sliders. Every interaction is a simple left-click or right-click directly on the canvas: left-click a star to visit its island, click an era notch to rewind/branch or advance through time, click the island pass to flood or bridge the fjord, click creatures/cottages/tidepools/spires for short notes, or right-click anywhere for a compact world menu.

| Island (living world + pass bridge) | Right-click world menu | Finite View (horizon & fossil loss) |
|---|---|---|
| ![Full-bleed sunlit pixel island view](docs/basin.png) | ![Compact right-click action menu over island](docs/network.png) | ![Finite view showing golden horizon and fossil glints](docs/aevum.png) |

## Prerequisites

The lab was verified on Windows x64 (`linux/amd64` container images). PowerShell 5.1 and PowerShell 7+ are both supported by the helper scripts.

| Tool | Version tested | Required for |
|---|---|---|
| Git | 2.52.0 | Cloning the repository |
| Docker Desktop (Linux containers) | Engine 29.0.1 | Pulling/building images and Kind |
| [Kind](https://github.com/kubernetes-sigs/kind/releases/tag/v0.30.0) | v0.30.0 | Local Kubernetes v1.34.0 cluster |
| [kubectl](https://kubernetes.io/docs/tasks/tools/install-kubectl-windows/) | v1.34.1 | Deploying and inspecting resources |
| Node.js / npm | 22.21.0 locally; 24.24.0 in CI & image | Running lint and tests outside Docker |
| Redis / Trivy / curl images | `7.4.7-alpine` / `0.77.0` / `8.17.0` | Datastore, scanning, availability probe |
| OpenTofu | 1.13.9 | Optional resource-quota bonus |

## Reproduce from a Clean Clone

Run each block from the repository root in the same PowerShell session. Keep the generated kubeconfig file private; `.gitignore` already excludes `*.kubeconfig`.

### 1. Clone and create the local cluster

```powershell
git clone https://github.com/jwm-dev/aeviternity.git
Set-Location aeviternity
docker version
kind version
kubectl version --client
$env:KUBECONFIG = Join-Path $PWD 'aevum.kubeconfig'
kind create cluster --name aevum --image kindest/node:v1.34.0 --kubeconfig "$env:KUBECONFIG" --wait 120s
kubectl config current-context
kubectl get nodes
kubectl get storageclass
```

Confirm the context is `kind-aevum`, the node is `Ready`, and `standard (default)` StorageClass is present.

### 2. Generate the Kubernetes Secret in memory

The repository ships only a non-working placeholder in [k8s/secret-template.yaml](k8s/secret-template.yaml), which is excluded from `kustomization.yaml`. Run [scripts/create-secret.ps1](scripts/create-secret.ps1) once per cluster to generate 32 random bytes in memory and stream the `redis-auth` Secret directly to Kubernetes without writing credentials to disk:

```powershell
kubectl apply -f k8s/namespace.yaml
./scripts/create-secret.ps1
kubectl -n aeviternity get secret redis-auth
```

The namespace enforces the `restricted` Pod Security standard. Only non-sensitive settings (`REDIS_ADDR` and `TICK_MS`) live in `k8s/configmap.yaml`.

### 3. Pull the published image (or build locally)

Pull the tested `2.2.0` release image from GitHub Container Registry (built and scanned in [run 50454938566](https://github.com/jwm-dev/aeviternity/actions/runs/50454938566)), tag it locally to match the manifests, and load it into Kind:

```powershell
$image = 'ghcr.io/jwm-dev/aeviternity:32cbd61175df5e3e0233a14f3e9793cdc39fc0f2'
docker pull $image
docker tag $image aeviternity:2.2.0
kind load docker-image aeviternity:2.2.0 --name aevum
```

To build directly from source instead:

```powershell
docker build --provenance=false --sbom=false -t aeviternity:2.2.0 .
docker image ls aeviternity:2.2.0
kind load docker-image aeviternity:2.2.0 --name aevum
```

### 4. Deploy and reach the application

```powershell
kubectl apply -k k8s
foreach ($app in 'redis','engine','aeviternity') {
  kubectl -n aeviternity rollout status "deployment/$app" --timeout=120s
}
kubectl -n aeviternity get pods,deploy,svc,pvc,configmap
kubectl -n aeviternity port-forward --address 127.0.0.1 svc/aeviternity 18787:80
```

Expect two `aeviternity` API pods, two `engine` worker pods, one `redis` pod, and a `Bound` 1 GiB `redis-data` PVC. Leave the port-forward open and visit `http://127.0.0.1:18787/`. Health and status endpoints are `/healthz`, `/ready`, and `/api/status`.

The simulation starts at `t = 0` (`Genesis`). Use the bottom **Era Timeline** to play, pause, restart (`↺`), or click any chapter (`Genesis` through `Apex`) to rewind/branch or advance forward through cosmic history. Left-click any star to visit its island, click the central island pass to flood or bridge the fjord, click creatures/cottages/tidepools/spires for short notes, or right-click anywhere for a compact world menu (*Send ship*, *Scramble seasons*, *Enrich tidepools*, *Test with storms*, *Branch timeline*, *Finite view*). Backend batch-study and telemetry endpoints (`/api/study`, `/api/csv`, `/api/status`) remain available over HTTP.

## Run Tests Locally

All 11 unit, integration, and bundle checks run via Node's built-in test runner. Point `TEST_REDIS_ADDR` at a disposable Redis container so the fenced-lease, fork, receipt, and study-queue test runs without skipping:

```powershell
npm.cmd ci --ignore-scripts
docker run -d --name aev-test -p 127.0.0.1:16391:6379 redis:7.4.7-alpine
docker exec aev-test redis-cli ping
$env:TEST_REDIS_ADDR = '127.0.0.1:16391'
npm.cmd run lint
npm.cmd test
docker rm -f aev-test
Remove-Item Env:TEST_REDIS_ADDR
```

The suite covers cosmic cooling and GHZ constraints, polynomial-time RAF closure, Eigen error catastrophe, Nowak cooperation thresholds, Kolchinsky–Wolpert scrambled-cue semantic information drop, Henrich pass-barrier isolation, deterministic CSV restart identity, Aevum Signor–Lipps masking, `/healthz` vs. `/ready` outage behavior, Redis lease fencing / forks / receipts / study jobs, and browser bundle parsing.

## Failure, Recovery, and Batch-Study Drills

Deploy the hardened in-cluster observer pod (`k8s/client.yaml`) so availability probes open fresh TCP connections through the `aeviternity` ClusterIP Service rather than pinning to a port-forwarded pod:

```powershell
kubectl apply -f k8s/client.yaml
kubectl -n aeviternity wait --for=condition=Ready pod/observer --timeout=90s
kubectl -n aeviternity get pvc
$r = '{"branch":"main","kind":"fastforward","params":{"ticks":35}}' | kubectl -n aeviternity exec -i observer -- curl -fsS -H 'Content-Type: application/json' --data-binary '@-' http://aeviternity/api/intervene | ConvertFrom-Json
$r
./scripts/availability.ps1
kubectl -n aeviternity get deploy/aeviternity
```

`availability.ps1` deletes one ready API replica while firing 24 consecutive requests through the Service; all 24 should return HTTP `200`, and the Deployment reconciles back to `2/2`.

Next, restart the single Redis pod (a brief readiness interruption is expected because Redis uses `Recreate` on a `ReadWriteOnce` PVC), verify the same receipt survives, and inspect pod Events, logs, and container resource usage:

```powershell
kubectl -n aeviternity rollout restart deploy/redis
kubectl -n aeviternity rollout status deploy/redis --timeout=120s
kubectl -n aeviternity rollout status deploy/aeviternity --timeout=120s
kubectl -n aeviternity exec observer -- curl -si "http://aeviternity/api/receipts/$($r.id)"
kubectl -n aeviternity describe pods -l app=aeviternity | Select-String 'Events:|Unhealthy|Started container'
kubectl -n aeviternity logs -l app=aeviternity --prefix --tail=6
docker exec aevum-control-plane crictl stats
```

To verify worker failover and parallel study execution:

```powershell
$st = kubectl -n aeviternity exec observer -- curl -fsS http://aeviternity/api/status | ConvertFrom-Json
kubectl -n aeviternity delete pod $st.main.worker --timeout=45s
kubectl -n aeviternity rollout status deploy/engine --timeout=60s
Start-Sleep -Seconds 5
kubectl -n aeviternity exec observer -- curl -fsS http://aeviternity/api/status
```

## CI/CD Pipeline

[.github/workflows/ci.yml](.github/workflows/ci.yml) runs on pull requests and pushes to `main` with workflow-level `contents: read` permission and SHA-pinned GitHub Actions:

1. Installs dependencies (`npm ci --ignore-scripts`), runs ESLint, and executes all 11 tests against a `redis:7.4.7-alpine` service container.
2. Builds the two-stage, digest-pinned container image (`node:24.24.0-alpine` deps stage into patched `alpine:3.25.1`, running as UID/GID `65532` with `readOnlyRootFilesystem: true`) and exports `image.tar`.
3. Scans `image.tar` with digest-pinned `aquasec/trivy:0.77.0` (`--exit-code 1 --severity CRITICAL`).
4. On `main` pushes only, uploads the scanned archive as an artifact and passes it to a separate `publish` job (`packages: write`) that tags and pushes the exact scanned image to GHCR under the full Git SHA.

[Pull request #1 run 50447066167](https://github.com/jwm-dev/aeviternity/actions/runs/50447066167) demonstrates the intentional test-gate failure (`expected 2, actual 1`), skipping image build, scanning, and publishing. [Run 50454938566](https://github.com/jwm-dev/aeviternity/actions/runs/50454938566) built, scanned, and published the `2.2.0` release.

## Optional OpenTofu Bonus

[infra/main.tf](infra/main.tf) (with the committed lockfile `infra/.terraform.lock.hcl`) provisions a `ResourceQuota` named `lab-budget` inside the local `aeviternity` namespace capping pods at `10`, claims at `2`, and requested storage at `2Gi`. No paid cloud resources are required:

```powershell
$env:TF_VAR_kubeconfig = $env:KUBECONFIG
tofu -chdir=infra init
tofu -chdir=infra validate
tofu -chdir=infra plan
tofu -chdir=infra apply
kubectl -n aeviternity get quota lab-budget
```

## Cleanup

Stop the port-forward with `Ctrl+C`. Destroy the optional quota first if applied, then remove the local Kind cluster (which deletes the local PVC data):

```powershell
$env:TF_VAR_kubeconfig = $env:KUBECONFIG
tofu -chdir=infra destroy
kind delete cluster --name aevum --kubeconfig "$env:KUBECONFIG"
Remove-Item -LiteralPath ./aevum.kubeconfig -ErrorAction SilentlyContinue
Remove-Item Env:KUBECONFIG, Env:TF_VAR_kubeconfig -ErrorAction SilentlyContinue
```
