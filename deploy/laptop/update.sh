#!/bin/sh
# Installs the newest version of the worker, if there is one. The updater runs this every two
# minutes. While the worker is busy with a song, the new version waits. If it doesn't start
# properly, the previous one returns.
set -euo pipefail
cd "$(dirname "$0")"

newest=${UPDATES_FROM:-ghcr.io/freestingo/armonic-worker:latest}
# GitHub only gives this signature to checks.yml on the main branch. Nothing else gets
# installed, so nothing reaches this laptop before it's merged.
signed_by=${SIGNED_BY:-"--certificate-identity https://github.com/freestingo/armonic/.github/workflows/checks.yml@refs/heads/main --certificate-oidc-issuer https://token.actions.githubusercontent.com"}
cosign=ghcr.io/sigstore/cosign/cosign:v3.1.6@sha256:7d08ec40d6f6fd9ced81a498c367ee6d4dd90d73218f58a791f78661bdbef769
# compose.yaml starts the worker from the image with the first name.
installed=ghcr.io/freestingo/armonic-worker:installed
previous=ghcr.io/freestingo/armonic-worker:previous

say() { echo "$(date -u '+%F %T') $*"; }

revision_of() { docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$1"; }
version_of() { revision_of "$1" | cut -c 1-7; }
created() { docker image inspect --format '{{.Created}}' "$1"; }
id_of() { docker image inspect --format '{{.Id}}' "$1"; }

# Asks the worker itself, because an update may have been interrupted.
running() { docker ps --filter name=^worker-armonic$ --format '{{.Label "org.opencontainers.image.revision"}}'; }

# Succeeds once the worker says that it has started. If it crashes, this fails right away. The limit
# is as long as the start period in worker/Dockerfile.
start() { docker compose --progress quiet up --detach --wait --wait-timeout "${START_LIMIT:-300}" worker; }

main() {
  # The worker locks this file during a song, and the updater during an update.
  [ -e /state/song ] || touch /state/song

  if [ -z "$(running)" ]; then
    if docker image inspect "$installed" > /dev/null 2>&1; then
      say "The worker isn't running, so it starts again"
      start || say "It didn't start properly"
    else
      say "Downloading the worker, which can take a few minutes"
    fi
  fi

  docker pull --quiet "$newest" > /dev/null
  image=$(docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "$newest" | grep "^${newest%:*}@" | tail -n 1)
  if grep -qsxF "$image" /state/failed; then
    return
  fi
  # The one for graphics cards has the same version, but it's another image.
  if [ "$(revision_of "$image")" = "$(running)" ] && [ "$(id_of "$image")" = "$(id_of "$installed")" ]; then
    return
  fi

  version=$(version_of "$image")
  # What's installed counts here, because the worker may not be running at the moment.
  if docker image inspect "$installed" > /dev/null 2>&1 &&
    [ "$(revision_of "$image")" != "$(revision_of "$installed")" ] &&
    ! expr "$(created "$image")" '>' "$(created "$installed")" > /dev/null; then
    say "Version $version isn't installed, because it isn't newer than version $(version_of "$installed")"
    return 1
  fi
  # shellcheck disable=SC2086 # these are several options
  if ! problem=$(docker run --rm "$cosign" verify $signed_by "$image" 2>&1 > /dev/null); then
    say "Version $version isn't installed, because its signature couldn't be confirmed: $(echo "$problem" | tail -n 1)"
    return 1
  fi

  exec 8< /state/song
  if ! flock -n 8; then
    say "Version $version waits until the song is over"
    flock 8
  fi
  say "Installing version $version"
  docker tag "$installed" "$previous" 2> /dev/null || true
  docker tag "$image" "$installed"
  if start; then
    say "Version $version runs"
  else
    say "Version $version didn't start properly:"
    docker logs --tail 20 worker-armonic 2>&1 || true
    if docker tag "$previous" "$installed" 2> /dev/null && start; then
      say "Version $(version_of "$installed") is back"
      # It isn't tried again. If the previous version hadn't started either, something else would
      # be the reason, such as the driver of a graphics card.
      echo "$image" > /state/failed
    fi
  fi
  # Older versions only take up space.
  docker image rm "$previous" > /dev/null 2>&1 || true
  docker image prune --force --filter label=org.opencontainers.image.source=https://github.com/freestingo/armonic > /dev/null
}

# On one line, so that the shell has read the whole file before it starts. Otherwise,
# replacing this file during an update could make it run a mix of both. Not "main && exit",
# because the shell would then ignore every error inside of main.
main; exit
