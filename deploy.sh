#!/usr/bin/env bash
set -euo pipefail

NAMESPACE="gprmax"
IMAGE="ghcr.io/hellothisisflo/gprmax-ui:latest"

echo "==> Creating namespace '$NAMESPACE'..."
kubectl create namespace "$NAMESPACE" --dry-run=client -o yaml | kubectl apply -f -

echo "==> Applying manifests..."
kubectl apply -n "$NAMESPACE" -f - <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: gprmax-ui
spec:
  replicas: 1
  selector:
    matchLabels:
      app: gprmax-ui
  template:
    metadata:
      labels:
        app: gprmax-ui
    spec:
      containers:
        - name: gprmax-ui
          image: ghcr.io/hellothisisflo/gprmax-ui:latest
          ports:
            - containerPort: 8000
          resources:
            requests:
              cpu: 100m
              memory: 128Mi
            limits:
              cpu: 900m
              memory: 384Mi
          readinessProbe:
            httpGet:
              path: /health
              port: 8000
            initialDelaySeconds: 5
            periodSeconds: 10
          livenessProbe:
            httpGet:
              path: /health
              port: 8000
            initialDelaySeconds: 10
            periodSeconds: 30
---
apiVersion: v1
kind: Service
metadata:
  name: gprmax
spec:
  type: ClusterIP
  selector:
    app: gprmax-ui
  ports:
    - port: 80
      targetPort: 8000
EOF

echo "==> Waiting for rollout..."
kubectl rollout status deployment/gprmax-ui -n "$NAMESPACE" --timeout=120s

echo ""
echo "==> Deployed! Pod status:"
kubectl get pods -n "$NAMESPACE"
echo ""
echo "Next step: configure Cloudflare tunnel (see TUNNEL-SETUP.md)"
echo "  Service address: http://gprmax.gprmax.svc.cluster.local:80"
echo ""
echo "Quick test: kubectl port-forward -n gprmax svc/gprmax 9000:80"
