# Run from the repository root after the matching main workflow has published.
param([string]$Revision = (git rev-parse HEAD))
$ErrorActionPreference = 'Stop'
if ($Revision -notmatch '^[a-f0-9]{40}$') { throw 'Supply a complete public commit SHA.' }
if ((kubectl config current-context) -ne 'kind-aevum') { throw 'Select kind-aevum first.' }
$remoteImage = "ghcr.io/jwm-dev/aeviternity:$Revision"
docker pull $remoteImage
if ($LASTEXITCODE) { throw 'Image unavailable. Check publication first.' }
# Use the immutable SHA as the Kind tag so a repeat deployment always rolls out new code.
$localImage = "aeviternity:$Revision"
docker tag $remoteImage $localImage
if ($LASTEXITCODE) { throw 'Tagging failed.' }
kind load docker-image $localImage --name aevum
if ($LASTEXITCODE) { throw 'Kind image load failed.' }
kubectl apply -f k8s/namespace.yaml
if ($LASTEXITCODE) { throw 'Namespace unavailable.' }
$secret = kubectl -n aeviternity get secret redis-auth --ignore-not-found -o name
if ($LASTEXITCODE) { throw 'Cannot check existing credentials.' }
if (!$secret) { & "$PSScriptRoot/create-secret.ps1" }
$manifest = kubectl kustomize k8s
if ($LASTEXITCODE) { throw 'Cannot render manifests.' }
$manifest.Replace('aeviternity:4.0.0', $localImage) | kubectl apply -f -
if ($LASTEXITCODE) { throw 'Apply failed.' }
foreach ($name in 'redis','engine','aeviternity') {
  kubectl -n aeviternity rollout status "deployment/$name" --timeout=150s
  if ($LASTEXITCODE) { throw "Rollout failed for $name." }
}
kubectl -n aeviternity get pods,svc,pvc
