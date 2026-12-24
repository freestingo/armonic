# Install Armonic on a server

You need:

- a Linux server with an Intel or AMD processor and [Docker](https://docs.docker.com/engine/install/)
- a [Tailscale](https://tailscale.com) account with [HTTPS certificates](https://tailscale.com/kb/1153/enabling-https) switched on

## Steps

1. Create a folder for Armonic and download its two files:

   ```bash
   sudo mkdir /opt/armonic && sudo chown "$USER" /opt/armonic && cd /opt/armonic
   curl -fsSLO https://raw.githubusercontent.com/freestingo/armonic/main/deploy/compose.yaml
   curl -fsSLO https://raw.githubusercontent.com/freestingo/armonic/main/deploy/update.sh
   ```

2. Connect it to Tailscale. This prints a link and waits until you have opened it and approved the machine:

   ```bash
   docker compose run --rm login
   ```

3. In [Tailscale's list of machines](https://login.tailscale.com/admin/machines), open the menu of `armonic` and choose **Disable key expiry**. Otherwise Armonic can't be reached any more after 180 days.

4. Start it:

   ```bash
   docker compose up --detach updater
   ```

After a minute or two, Armonic is at `https://armonic.<your tailnet>.ts.net` on every device in your tailnet. The first visit may take up to a minute, because Tailscale has to get a certificate. Nothing answers on the server's public address.

## Updates

The updater looks for a new version every two minutes and installs it. It only accepts versions that GitHub built and signed from the `main` branch.

Before each update it copies the database. If the new version doesn't start properly, or the server loses power in the middle of the update, the previous version returns with that copy, and Armonic shows a message. The version that failed isn't tried again.

| To find out | Look at |
|---|---|
| what the updater did | `docker logs updater-armonic` |
| why a version didn't start | `/opt/armonic/updates/failed.log` |

To try a failed version once more, delete `/opt/armonic/updates/failed.json`.

The updater replaces the app, but not the two files from step 1. When they change, download them again and run `docker compose up --detach`.

## What's in the folder

| | |
|---|---|
| `armonic-data/` | Armonic's database |
| `ts/` | The login to Tailscale. Keep it private. |
| `.env` | The installed version |
| `updates/` | What went wrong with the last update, if anything |
| `before-update/` | Only there during an update: what's needed to go back |

To stop Armonic for a while, run `docker compose stop`. Stopping only the app isn't enough, because the updater starts it again. To remove Armonic, run `docker compose down`, delete the folder, and remove the machine from Tailscale's list.
