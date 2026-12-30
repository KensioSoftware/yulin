#!/usr/bin/env bash

# Waits until the npm registry serves a version that has just been published.
#
# Publishing returns while npm is still processing the package, and installing
# the version fails until that ends. 1.29.0 took ten minutes.
#
# Run by .releaserc.yaml between the npm publish and the GitHub Release. The
# version is already published by then, so giving up only warns. Failing here
# would leave the version without a GitHub Release.

set -euo pipefail

VERSION="${1:?Usage: wait-for-npm.sh VERSION [TIMEOUT_SECONDS]}"
TIMEOUT_SECONDS="${2:-1200}"
POLL_SECONDS=10
PACKAGE="@kensio/yulin@${VERSION}"

# --prefer-online stops npm answering from its local cache. The output is empty
# for a version the registry does not have, and any npm error is another reason
# to try again.
until [[ "$(npm view "${PACKAGE}" version --prefer-online 2>/dev/null || true)" == "${VERSION}" ]]; do
  if ((SECONDS >= TIMEOUT_SECONDS)); then
    echo "::warning::${PACKAGE} is published, but npm was not serving it after ${SECONDS}s." >&2
    exit 0
  fi

  echo "Waiting for npm to serve ${PACKAGE} (${SECONDS}s)" >&2
  sleep "${POLL_SECONDS}"
done

echo "npm is serving ${PACKAGE} after ${SECONDS}s" >&2
