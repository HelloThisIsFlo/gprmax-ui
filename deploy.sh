#!/usr/bin/env bash
set -euo pipefail

NAMESPACE="gprmax"

echo "==> Creating namespace '$NAMESPACE'..."
kubectl create namespace "$NAMESPACE" --dry-run=client -o yaml | kubectl apply -f -

SCRIPT_DIR="$(dirname "$0")"

echo "==> Applying manifests..."
kubectl apply -n "$NAMESPACE" -f "$SCRIPT_DIR/k8s.yaml"

echo "==> Waiting for rollout..."
kubectl rollout status deployment/gprmax-ui -n "$NAMESPACE" --timeout=120s

echo ""
echo "==> Deployed! Pod status:"
kubectl get pods -n "$NAMESPACE"
echo ""
echo "Live at: https://gprmax.kempenich.ai"
echo ""
echo "Quick test: kubectl port-forward -n gprmax svc/gprmax 9000:80"
