#!/bin/bash
# Stands in for Docker's runc on a cloud machine, and then calls the real one.
#
# Whatever leaves such a machine passes a proxy with a certificate of its own. The machine trusts
# it, but containers don't know it, so they can't download anything. Docker uses runc to start
# every container, also for every step of a build. So this is the one place where all of them can
# get the machine's certificates, without a change to our Dockerfiles. Images stay as they are,
# because the file is in /dev, which is never a part of them.
set -euo pipefail

previous=
for argument in "$@"; do
  if [ "$previous" = --bundle ]; then
    settings=$(jq --arg file /dev/cloud-certificates.crt '
      .mounts += [{
        type: "bind", source: "/etc/ssl/certs/ca-certificates.crt", destination: $file, options: ["rbind", "ro"]
      }] |
      .process.env += [("SSL_CERT_FILE", "NODE_EXTRA_CA_CERTS", "REQUESTS_CA_BUNDLE") + "=" + $file]
    ' "$argument/config.json")
    echo "$settings" > "$argument/config.json"
  fi
  previous=$argument
done

exec /usr/bin/runc "$@"
