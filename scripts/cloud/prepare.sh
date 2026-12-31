#!/bin/bash
# Gets one of Claude's cloud machines ready for the checks and tests. That takes about a minute.
# Run it there before anything else, and again if Docker isn't running any more:
#
#   bash scripts/cloud/prepare.sh
set -euo pipefail
cd "$(dirname "$0")/../.."

# It changes the whole machine, and nobody wants that on their own computer.
if [ "${CLAUDE_CODE_REMOTE:-}" != true ]; then
  echo "This is only for Claude's cloud machines" >&2
  exit 1
fi

# The machine has an older Node. It looks for programs in ~/.local/bin first, so the right one goes
# there. This is the official download, because the one from `pnpm runtime` has no npx, and the
# machine's old npx ignores the one-week rule in .npmrc. pnpm switches to its right version itself.
version=v$(cat .node-version)
if [ "$(node --version)" != "$version" ]; then
  curl --fail --silent --show-error "https://nodejs.org/dist/$version/node-$version-linux-x64.tar.xz" |
    tar --extract --xz --directory ~/.local --strip-components 1
fi
# The machine only has the branch that it started on, and the film compares that with main.
git fetch --quiet origin main
pnpm install --frozen-lockfile
pnpm exec playwright install --with-deps --only-shell chromium webkit

# Docker is installed, but it isn't running. It takes the first runc that it finds.
if ! docker info > /dev/null 2>&1; then
  install -D scripts/cloud/runc.sh /opt/armonic/runc
  PATH=/opt/armonic:$PATH nohup dockerd > /var/log/dockerd.log 2>&1 &
  timeout 30 sh -c 'until docker info; do sleep 1; done' > /dev/null 2>&1
fi

echo "Ready, with Node $(node --version), pnpm $(pnpm --version) and Docker $(docker version --format '{{.Server.Version}}')"
