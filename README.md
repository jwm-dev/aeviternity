# Aeviternity

[![Verify and publish](https://github.com/jwm-dev/aeviternity/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/jwm-dev/aeviternity/actions/workflows/ci.yml)
[Technical report (PDF)](REPORT.pdf) · [Milestone evidence](evidence/) · [Pull request #1](https://github.com/jwm-dev/aeviternity/pull/1) · [Container package](https://github.com/jwm-dev/aeviternity/pkgs/container/aeviternity)

Aeviternity is a distributed multi-scale simulation that runs on Kubernetes and Redis. Instead of scrubbing through a fixed historical animation, the simulation begins at `t = 0` in a hot, uniform universe and advances across real dynamical thresholds—cosmic cooling, galactic metallicity enrichment and supernova sterilization, autocatalytic reaction closure, replication error thresholds, spatial cooperation, predictive control, cumulative culture, and light-cone-delayed interstellar percolation. Every regime is reversible, forkable into counterfactual branches, and observable either directly or through a biased **Aevum Record** lens.

![Aeviternity 3.0 — eight nested real-scale pixel-art dioramas from Genesis to Orbital Ring](docs/observatory.png)

## Architecture

- **`app/story.js`** tracks one continuous physical causal ledger (`state.story`) across 8 distinct eras: cooling plasma ripples → collapsing cosmic-web filaments & supernova `Z` enrichment → accretion disk & comet water delivery → abyssal hydrothermal vents & protocells → stromatolite `O₂` poisoning methane haze into **Snowball Earth** → Carboniferous forests burying black **coal** seams & surviving asteroid winters → rotating 3D night-side energy grids burning stored coal → orbital rings launching ships across neighboring stars. Real failure branches (`snowball`, `greenhouse`, `impact`, `overshoot`) replace guaranteed marches to Apex.
- **`app/kernel.js`** retains the deterministic `aevum-kernel/2.0` checkpoint (~25–45 KB JSON) with keyed hashing so forked branches share identical cosmic, weather, and supernova draws.
- **`app/clock.js`** runs the adaptive cosmological clock alongside the Equation-Free multiscale loop and `stepStory(state)`.
- **`app/record.js`** filters live state into **Finite View**—recombination fog, light-cone horizon, inverse-square attenuation, and Signor–Lipps fossil loss.
- **`app/store.js` & `app/server.js`** separate two stateless HTTP API replicas from two lease-holding worker pods. Lua scripts fence every Redis commit by random lease token, retain immutable command receipts, rewind deterministically onto forked branches, and drain parallel `24×3` batch studies.
- **`app/web/`** renders each era as its own full-bleed animated pixel-art diorama with zero sidebars, drawers, tables, or sliders. Only a minimal age caption, a single eye toggle for Finite View, one concrete story line, and the clickable **Genesis → Apex** Era Timeline appear; every action is a left-click or right-click directly on the scene.

| Abyssal Vents (3.75 Gyr ago) | Carboniferous Coal Forests (211 Myr ago) | Night-Side Energy Grid (1794 CE) |
|---|---|---|
| ![Hydrothermal chimneys over molten magma](docs/basin.png) | ![Sunlit continent with black coal seam](docs/network.png) | ![Rotating 3D pixel globe with city lights](docs/aevum.png) |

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

Pull the tested `3.0.0` release image from GitHub Container Registry (built and scanned in [run 50456419310](https://github.com/jwm-dev/aeviternity/actions/runs/50456419310)), tag it locally to match the manifests, and load it into Kind:

```powershell
$image = 'ghcr.io/jwm-dev/aeviternity:91d8f4663abbb2636279344343ce1cf5cb9913a8'
docker pull $image
docker tag $image aeviternity:3.0.0
kind load docker-image aeviternity:3.0.0 --name aevum
```

To build directly from source instead:

```powershell
docker build --provenance=false --sbom=false -t aeviternity:3.0.0 .
docker image ls aeviternity:3.0.0
kind load docker-image aeviternity:3.0.0 --name aevum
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

The simulation starts at `t = 0` (`Genesis · 380 kyr`). Use the bottom **Era Timeline** to play, pause, restart (`↺`), or click any diorama (**Genesis → Stars → Disk → Vents → Oxygen → Life → Lights → Apex**) to jump forward or rewind onto a fresh branch. Left-click objects on screen for short notes or right-click anywhere for era-specific physical actions (*Stir ripples*, *Trigger supernova*, *Drop icy comets*, *Nudge orbit*, *Boost magma heat*, *Erupt volcano*, *Strike 10-km asteroid*, *Shift to solar*, *Burn coal reserve*, *Broadcast / radio-quiet*). Backend batch-study and telemetry endpoints (`/api/study`, `/api/csv`, `/api/status`) remain live over HTTP.

## Run Tests Locally

All 12 unit, integration, physical-coupling, and bundle checks run via Node's built-in test runner. Point `TEST_REDIS_ADDR` at a disposable Redis container so the fenced-lease, fork, receipt, and study-queue test runs without skipping:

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

[Pull request #1 run 50447066167](https://github.com/jwm-dev/aeviternity/actions/runs/50447066167) demonstrates the intentional test-gate failure (`expected 2, actual 1`), skipping image build, scanning, and publishing. [Run 50456419310](https://github.com/jwm-dev/aeviternity/actions/runs/50456419310) built, scanned, and published the `3.0.0` release.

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
