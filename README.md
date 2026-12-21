# Aeviternity

[![Verify and publish](https://github.com/jwm-dev/aeviternity/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/jwm-dev/aeviternity/actions/workflows/ci.yml) · [Public image](https://github.com/jwm-dev/aeviternity/pkgs/container/aeviternity) · [Technical report](REPORT.pdf) · [Evidence](evidence/) · [Original submission](https://github.com/jwm-dev/aeviternity/tree/cde327fef2062e082270e9ba3c5d6ddf75e8f537)

Follow the expansion of the universe from the hot plasma to the last signals in a 50-billion-year model. A population that leaves a star can outlive it.

![The reference disk during stellar settlement](docs/disk-v5.png)

## Looking around

- Click a star, planet or subject to move inward. Click empty space to step back. Click the title to see the whole field and again to resume automatic tracking. Space pauses. Arrow keys step. Shift plus an arrow moves between events. Click the timeline to revisit an observation or the caption to follow an earlier cause.
- Right-click or hold to compare possibilities. Select a path to follow it. Both histories can continue on the workers. Click the comparison at the top to switch.
- Seed **816** is a deliberately selected example. At observation 100, click the pale grazer. Compare its last sighting with the current position of the predator. Right-click near the rock before it commits and compare travel costs.
- In the spiral disk, click an amber star to trace its ancestors. Click it again to follow the parent. A cross marks an exhausted stellar group. On the wider map, click an active region to see its received signals. Click that region again to inspect its disk.
- The **?** menu offers other initial conditions and CSV export. Seed 814 has oceans with no local origin in this model. Append `?seed=814` to the offline file URL to see it.

## Tested release

The [two-page report](REPORT.pdf) covers [commit c07127a](https://github.com/jwm-dev/aeviternity/tree/c07127ade971ca0c050acc65360868bbe0210e5f), published by [run 50728008622](https://github.com/jwm-dev/aeviternity/actions/runs/50728008622). The report and screenshots were added after testing that release. Evidence 06 records the [intentional failed gate](https://github.com/jwm-dev/aeviternity/actions/runs/50447066167) from the earlier course milestone. The other 18 terminal captures show v5. The in-cluster failure drills use the disposable lab. The 80-job study uses the separate local deployment of the same image.

## Reproduce the deployment

The tested Windows environment used PowerShell 7.6.9, Git 2.52.0, Docker Desktop with Linux containers (Engine 29.0.1), Kind v0.30.0, Kubernetes v1.34.0, kubectl v1.34.1 and Kind's default local-path StorageClass. Put git, docker, kind and kubectl on PATH and start Docker Desktop. Use PowerShell in the repository root throughout. Internet access is needed to pull public images. No paid service or registry login is required.

```powershell
git clone https://github.com/jwm-dev/aeviternity.git
Set-Location aeviternity
docker version
kind version
kubectl version --client
$cluster = 'aev-grade5'
$env:KUBECONFIG = Join-Path $env:TEMP "$cluster.config"
kind create cluster --name $cluster --image kindest/node:v1.34.0@sha256:7416a61b42b1662ca6ca89f02028ac133a309a2a30ba309614e8ec94d976dc5a --wait 150s
kubectl config current-context
kubectl get nodes
kubectl get storageclass
$sha = 'c07127ade971ca0c050acc65360868bbe0210e5f'  # image tested in REPORT.pdf
docker pull "ghcr.io/jwm-dev/aeviternity:$sha"
./scripts/deploy.ps1 -Cluster $cluster -Revision $sha
kubectl -n aeviternity get deployments,pods,svc,pvc
kubectl -n aeviternity get configmap/aeviternity secret/redis-auth
foreach ($d in 'redis','engine','aeviternity') {
  kubectl -n aeviternity rollout status "deploy/$d" --timeout=150s
}
kubectl -n aeviternity port-forward --address 127.0.0.1 svc/aeviternity 18787:80
```

Open [the app](http://127.0.0.1:18787/), [liveness](http://127.0.0.1:18787/healthz), [readiness](http://127.0.0.1:18787/ready) and [current worker and tick](http://127.0.0.1:18787/api/status). Expect two API and two engine replicas, one Redis pod, two ClusterIP Services and a Bound claim. Stop the forward with Ctrl+C before the drills. Repeat the forward after any API pod replacement. A second shell needs the same cluster and KUBECONFIG assignments. Skip cluster creation on subsequent visits.

To deploy the newest published main image, set `$sha = git rev-parse HEAD` instead of the tested SHA. If a new push is building, wait for both jobs to succeed. The deployment script checks the Kind context, pulls the SHA, tags and loads the image into Kind, applies the namespace, and checks for redis-auth. If absent, [create-secret.ps1](scripts/create-secret.ps1) generates 32 random bytes and pipes the resource directly to kubectl. The [template](k8s/secret-template.yaml) documents the keys. Preserve the existing Secret on repeat deployments. Never commit generated values, kubeconfig or state files. The script renders `kubectl kustomize k8s`, substitutes the SHA for both application roles and applies the result. Applying raw manifests would switch back to the development tag.

## Tests and container

Local tests used Node 22.21.0, npm 10.9.4 and Redis 7.4.7. Actions runs Node 24.24.0. Use a free loopback port and a new disposable container name. Expect 24 passing tests. Without TEST_REDIS_ADDR the integration tests skip.

```powershell
npm.cmd ci --ignore-scripts
docker run -d --name aev-check -p 127.0.0.1:16386:6379 redis:7.4.7-alpine
docker exec aev-check redis-cli ping
$env:TEST_REDIS_ADDR = '127.0.0.1:16386'
npm.cmd run lint
npm.cmd test
docker build -t aeviternity:5.0.0 .
docker run --rm aeviternity:5.0.0 node -p 'process.getuid()'
docker rm -fv aev-check
Remove-Item Env:TEST_REDIS_ADDR
node -e "require('fs').writeFileSync('../Aeviternity-5.html',require('./app/server').bundle())"
```

Open the generated file for standalone simulation. The browser saves histories on that device and runs only while open. With the cluster forward active, `node scripts/study.js > ../study.json` submits 80 worker jobs across 20 seeds, four treatments and at most 550 observations per run. Compare physical ages as well as observation counts.

## Failure and recovery drills

Use the disposable lab. Redis restarts temporarily withdraw readiness. The client makes fresh requests through the Service. Use the same shell as the cluster commands.

```powershell
kubectl apply -f k8s/client.yaml
kubectl -n aeviternity wait --for=condition=Ready pod/observer --timeout=120s
kubectl -n aeviternity get pvc
$receipt = kubectl -n aeviternity exec observer -- curl -fsS -H 'Content-Type: application/json' -d '{"kind":"step"}' http://aeviternity/api/intervene | ConvertFrom-Json
$id = $receipt.id
Start-Sleep -Seconds 4
kubectl -n aeviternity exec observer -- curl -fsS "http://aeviternity/api/receipts/$id"
./scripts/availability.ps1 -Cluster $cluster
kubectl -n aeviternity get pods -o wide
kubectl -n aeviternity rollout restart deploy/redis
kubectl -n aeviternity rollout status deploy/redis --timeout=120s
kubectl -n aeviternity rollout status deploy/aeviternity --timeout=90s
kubectl -n aeviternity get pods,pvc
kubectl -n aeviternity exec observer -- curl -fsS "http://aeviternity/api/receipts/$id"
kubectl -n aeviternity logs deploy/aeviternity --tail=12
kubectl -n aeviternity describe pods -l app=aeviternity
kubectl -n aeviternity get events --sort-by=.lastTimestamp
kubectl -n aeviternity top pods
```

Compare receipt ID, tick and branch. Wait for a committed receipt before restarting Redis. Standard Kind has no Metrics API. When `top` reports it unavailable, use `docker exec "$cluster-control-plane" crictl stats`. Check Events for readiness failures and confirm endpoints return after Redis reconnects. If the PVC stays Pending, check the default StorageClass and Redis scheduling. A missing image usually means the commit has not published or the image was loaded into a different cluster.

## Optional bonus · OpenTofu

[infra/main.tf](infra/main.tf) configures a namespace ResourceQuota for ten pods, two PVCs and 2 GiB of storage requests. This leaves room for two rolling deployments and the drill client while limiting accidental use of local disk. OpenTofu 1.13.9 and the locked Kubernetes provider 2.38.0 run locally. After deploying to the new lab, run the following once per new state directory.

```powershell
tofu -chdir=infra init
tofu -chdir=infra validate
tofu -chdir=infra plan "-out=lab.tfplan" "-var=kubeconfig=$env:KUBECONFIG" "-var=cluster=$cluster"
tofu -chdir=infra apply lab.tfplan
kubectl -n aeviternity describe resourcequota lab-budget
```

Keep the state local. If the quota already exists and you intentionally want to adopt it into empty state, run `tofu -chdir=infra import "-var=kubeconfig=$env:KUBECONFIG" "-var=cluster=$cluster" kubernetes_resource_quota_v1.budget aeviternity/lab-budget` before planning. Use separate state for each cluster.

## Cleanup

For the disposable lab only, remove the quota first if installed. Deleting Kind deletes its local volumes and histories.

```powershell
tofu -chdir=infra destroy "-var=kubeconfig=$env:KUBECONFIG" "-var=cluster=$cluster"
kind delete cluster --name $cluster
Remove-Item Env:KUBECONFIG
```

## Model boundaries

[Expansion and photon travel](app/core.js) use a flat cosmological approximation. The early plasma is an extrapolation. The [stellar model](app/cosmos.js) follows 36 clouds and resolves four disks. [Life](app/biosphere.js) depends on a conditional origin model, finite inputs, competition and oxygen sinks. [Society](app/society.js) samples encounters and technological change. An animal's plan and a machine's self-maintenance are observable behaviors. Subjective experience remains unresolved.

Each [representative disk](app/galaxy.js) samples 192 stellar groups. Transport time limits settlement. Main-sequence exhaustion ends a site's support in this simplified model. [Distant regions](app/mantle.js) use a coarse formation hypothesis and delayed measurements. They do not repeat the detailed surface simulation. The reference history illustrates a possibility. Neither its probability nor the frequency of inhabited regions is an empirical prediction. The HTTP write API is intended for a trusted local lab.
