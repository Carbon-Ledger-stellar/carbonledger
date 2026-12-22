#!/usr/bin/env bash
set -euo pipefail

# Rollback script for CarbonLedger deployments.
#
# Usage:
#   scripts/rollback.sh [ENVIRONMENT] [IMAGE_TAG]
#
# Arguments:
#   ENVIRONMENT  Target environment (default: production)
#   IMAGE_TAG    Specific immutable image tag or digest to roll back to
#                (e.g. "1.4.2" or "sha256:abc123..."). May also be supplied
#                via the IMAGE_TAG environment variable.
#
# Environment variables:
#   NAMESPACE         Kubernetes namespace (default: carbonledger)
#   ROLLBACK_TIMEOUT  Rollout timeout (default: 300s)
#   IMAGE_REPOSITORY  Image repository without tag (default: carbonledger/backend)
#   IMAGE_TAG         Fallback for the second positional argument
#
# Behaviour:
#   - Canary traffic is always stopped first (canary weight set to 0 and
#     canary deployment scaled to 0 replicas).
#   - When IMAGE_TAG is provided, the stable backend deployment is pinned to
#     that exact immutable tag/digest via `kubectl set image`, making the
#     rollback deterministic and reproducible.
#   - When IMAGE_TAG is omitted, the script falls back to `kubectl rollout undo`
#     and prints the image tag recorded in the revision it rolled back to.

ENVIRONMENT=${1:-production}
TARGET_TAG=${2:-${IMAGE_TAG:-}}
NAMESPACE=${NAMESPACE:-carbonledger}
TIMEOUT=${ROLLBACK_TIMEOUT:-300s}
IMAGE_REPOSITORY=${IMAGE_REPOSITORY:-carbonledger/backend}

echo "Rolling back ${ENVIRONMENT} backend and canary..."

# Stop canary traffic first. This is a single routing change, normally under
# one minute, and leaves the known-good stable deployment untouched.
kubectl annotate ingress backend-canary -n "$NAMESPACE" \
  nginx.ingress.kubernetes.io/canary-weight=0 --overwrite
kubectl scale deployment backend-canary -n "$NAMESPACE" --replicas=0

if [[ -n "$TARGET_TAG" ]]; then
  echo "Pinning backend to immutable image tag: ${IMAGE_REPOSITORY}:${TARGET_TAG}"
  kubectl set image "deployment/backend" \
    "backend=${IMAGE_REPOSITORY}:${TARGET_TAG}" \
    -n "$NAMESPACE"
  kubectl rollout status deployment/backend -n "$NAMESPACE" --timeout="$TIMEOUT"
else
  echo "No IMAGE_TAG provided; falling back to kubectl rollout undo."

  # Roll the stable deployment back to the immediately previous Kubernetes
  # revision. This intentionally avoids guessing a mutable image tag.
  kubectl rollout undo deployment/backend -n "$NAMESPACE" --timeout="$TIMEOUT"
  kubectl rollout status deployment/backend -n "$NAMESPACE" --timeout="$TIMEOUT"

  # Report the image tag recorded in the revision we rolled back to so the
  # operator can pin it explicitly on future rollbacks.
  ROLLED_BACK_IMAGE=$(kubectl get deployment/backend -n "$NAMESPACE" \
    -o jsonpath='{.spec.template.spec.containers[?(@.name=="backend")].image}' 2>/dev/null || true)
  if [[ -n "$ROLLED_BACK_IMAGE" ]]; then
    echo "Rolled back to image: ${ROLLED_BACK_IMAGE}"
  else
    echo "Warning: could not determine image tag of rolled-back revision." >&2
  fi
fi

echo "Rollback completed successfully."