#!/usr/bin/env bash
set -euo pipefail

# Never send a working directory (even ignored local files) to the builder.
if [[ -e ${1:?Pass a new output path for the image ID} ]]; then
  echo "Refusing to overwrite an existing release ID" >&2
  exit 2
fi
revision=$(git rev-parse --verify HEAD)
git archive "$revision" package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json turbo.json \
  apps packages prisma/schema infra/release/{Dockerfile,Dockerfile.dockerignore,probe.mjs} |
  docker build --platform linux/amd64 --load --provenance=false \
    --label "org.opencontainers.image.revision=$revision" \
    --iidfile "$1" -f infra/release/Dockerfile -
