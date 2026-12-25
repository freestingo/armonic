#!/bin/sh
# Installs the newest version of Armonic, if there is one. The updater runs this every two
# minutes. If the new version doesn't start properly, the previous one returns with its
# database, and the app says so.
set -euo pipefail
cd "$(dirname "$0")"

newest=${UPDATES_FROM:-ghcr.io/freestingo/armonic:latest}
# GitHub only gives this signature to checks.yml on the main branch. Nothing else gets
# installed, so nothing goes live without the owner's approval.
signed_by=${SIGNED_BY:-"--certificate-identity https://github.com/freestingo/armonic/.github/workflows/checks.yml@refs/heads/main --certificate-oidc-issuer https://token.actions.githubusercontent.com"}
cosign=ghcr.io/sigstore/cosign/cosign:v3.1.6@sha256:7d08ec40d6f6fd9ced81a498c367ee6d4dd90d73218f58a791f78661bdbef769

say() { echo "$(date -u '+%F %T') $*"; }
compose() { docker compose --progress quiet "$@"; }

installed() { sed -n 's/^ARMONIC_IMAGE=//p' .env; }

use() {
  grep -q '^ARMONIC_IMAGE=' .env || echo 'ARMONIC_IMAGE=' >> .env
  sed -i "s|^ARMONIC_IMAGE=.*|ARMONIC_IMAGE=$1|" .env
}

version_of() {
  docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$1" | cut -c 1-7
}

created() { docker image inspect --format '{{.Created}}' "$1"; }

# Once Docker has downloaded a newer "latest", it no longer finds the installed version, unless
# that has a name of its own. The way back needs it, also without a connection to the internet.
remember() { docker tag "$1" "${newest%:*}:installed"; }

# Succeeds once the app says that it's healthy.
start() {
  compose up --detach tailscale &&
    compose up --detach --no-deps --wait --wait-timeout "${START_LIMIT:-60}" app
}

# Keeps all that's needed to go back. It only counts while the folder has this exact name.
# That's why it gets the name last and loses it first: a power cut can't leave half a copy.
save() {
  rm -rf before-update.part &&
    mkdir before-update.part &&
    cp -a armonic-data before-update.part/data &&
    installed > before-update.part/image &&
    echo "$1" > before-update.part/new-image &&
    sync &&
    mv before-update.part before-update &&
    sync
}

discard() {
  mv before-update before-update.part
  rm -rf before-update.part
}

go_back() {
  previous=$(cat before-update/image)
  failed=$(cat before-update/new-image)
  compose logs --no-log-prefix --tail 200 app > updates/failed.log 2>&1 || true
  compose rm --stop --force app
  rm -rf armonic-data
  cp -a before-update/data armonic-data
  use "$previous"
  # The app shows this, and the version isn't tried again.
  echo "{\"version\": \"$(version_of "$failed")\", \"image\": \"$failed\", \"at\": \"$(date -u +%FT%TZ)\"}" > updates/failed.part
  mv updates/failed.part updates/failed.json
  sync
  # Once the previous version runs, its database changes again, so the copy is only used once.
  discard
  if [ -z "$previous" ]; then
    say "Version $(version_of "$failed") didn't start properly, and there is no version to go back to"
  elif start; then
    say "Version $(version_of "$failed") didn't start properly, so version $(version_of "$previous") is back"
  else
    say "Version $(version_of "$failed") didn't start properly, and version $(version_of "$previous") doesn't start any more either"
  fi
}

# The folder with the audio files, if the app says that it can't be reached. An app that says
# nothing may never stop the updater, because then only the next version can help.
unreachable_folder() {
  docker exec tailscale-armonic wget -q -T 10 -O - http://127.0.0.1:3000/api/health 2> /dev/null |
    sed -n 's/.*"unreachableFolder":"\([^"]*\)".*/\1/p' || true
}

# Whether a new container finds the folder. It gets three seconds, like the app, because starting
# again doesn't help against a slow drive. A drive that has stopped answering can keep Docker
# waiting for minutes, and updates shouldn't have to wait for that.
is_back() {
  timeout 30 docker compose --progress quiet run --rm --no-deps --name folder-check-armonic \
    --entrypoint timeout app 3 test -e "$1/armonic-folder.txt" > /dev/null 2>&1
}

keep_running() {
  if [ -z "$(installed)" ]; then
    return
  fi
  if [ -z "$(docker ps --quiet --filter name=^app-armonic$)" ]; then
    say "The app isn't running, so it starts again"
    start || say "It didn't start properly"
    return
  fi
  # When Tailscale's container restarts, it gets a new network, and the app is left behind in
  # the old one: healthy, but out of reach. Creating the app again brings them together.
  if [ "$(docker inspect --format '{{.State.Health.Status}}' app-armonic)" = healthy ] &&
    docker exec tailscale-armonic true 2> /dev/null &&
    ! docker exec tailscale-armonic wget -q -T 10 -O /dev/null http://127.0.0.1:3000/api/health; then
    say "Tailscale can't reach the app, so the app starts again"
    compose up --detach --no-deps --force-recreate app
  fi
  # Docker only looks for that folder when the app starts. After a restart of the server, a network
  # drive can arrive later than that, and the app would never see it. A new container does.
  folder=$(unreachable_folder)
  # Stays behind if the drive didn't answer the last time.
  timeout 10 docker rm --force folder-check-armonic > /dev/null 2>&1 || true
  if [ -n "$folder" ] && is_back "$folder" && [ -n "$(unreachable_folder)" ]; then
    say "The folder with the audio files is back, so the app starts again"
    compose up --detach --no-deps --force-recreate app
  fi
}

main() {
  # One at a time, also when someone runs this by hand.
  exec 9> .update-lock
  flock -n 9 || return 0

  touch .env
  # It holds the laptop's key, so it's only for the owner of this folder.
  chown "$(stat -c %u:%g .)" .env
  chmod 600 .env
  if ! grep -q '^LAPTOP_KEY=' .env; then
    echo "LAPTOP_KEY=$(od -An -N 32 -t x1 /dev/urandom | tr -d ' \n')" >> .env
  fi
  mkdir -p updates
  # Both have to belong to the app's user. If Docker was faster, they belong to the administrator.
  for folder in armonic-data $(grep -q '^AUDIO_ROOT=' .env || echo audio); do
    mkdir -p "$folder"
    [ "$(stat -c %u "$folder")" = 1000 ] || chown 1000:1000 "$folder"
  done

  if [ -d before-update ]; then
    say "The last update was interrupted"
    go_back
  fi
  keep_running
  [ -z "$(installed)" ] || remember "$(installed)"

  docker pull --quiet "$newest" > /dev/null
  image=$(docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "$newest" | grep "^${newest%:*}@" | tail -n 1)
  if [ "$image" = "$(installed)" ] || grep -qsF "$image" updates/failed.json; then
    return
  fi

  version=$(version_of "$image")
  # An older version may not understand the database any more.
  if [ -n "$(installed)" ]; then
    installed_on=$(created "$(installed)")
    if ! expr "$(created "$image")" '>' "$installed_on" > /dev/null; then
      say "Version $version isn't installed, because it isn't newer than version $(version_of "$(installed)")"
      return 1
    fi
  fi
  # shellcheck disable=SC2086 # these are several options
  if ! problem=$(docker run --rm "$cosign" verify $signed_by "$image" 2>&1 > /dev/null); then
    say "Version $version isn't installed, because its signature couldn't be confirmed: $(echo "$problem" | tail -n 1)"
    return 1
  fi

  say "Installing version $version"
  compose stop app
  if ! save "$image"; then
    say "The database couldn't be copied, so nothing was updated"
    start
    return 1
  fi
  use "$image"
  # An earlier failure is history now.
  rm -f updates/failed.json updates/failed.log
  if ! start; then
    go_back
    return
  fi
  previous=$(cat before-update/image)
  discard
  say "Version $version runs"
  # Older versions only take up space: the one before this, and any that failed.
  remember "$image"
  [ -z "$previous" ] || docker image rm "$previous" > /dev/null 2>&1 || true
  docker image prune --force --filter label=org.opencontainers.image.source=https://github.com/freestingo/armonic > /dev/null
}

# On one line, so that the shell has read the whole file before it starts. Otherwise,
# replacing this file during an update could make it run a mix of both. Not "main && exit",
# because the shell would then ignore every error inside of main.
main; exit
