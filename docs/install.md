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

3. Decide where the audio files should go. Without a decision, they go to `/opt/armonic/audio` on the server's own disk. [This section](#the-folder-for-the-audio-files) explains how to use another disk or a network drive.

4. In [Tailscale's list of machines](https://login.tailscale.com/admin/machines), open the menu of `armonic` and choose **Disable key expiry**. Otherwise Armonic can't be reached any more after 180 days.

5. Start it:

   ```bash
   docker compose up --detach updater
   ```

   After a minute or two, Armonic is at `https://armonic.<your tailnet>.ts.net` on every device in your tailnet. The first visit may take up to a minute, because Tailscale has to get a certificate. Nothing answers on the server's public address.

6. Open Armonic, go to **Settings** and choose the folder for the audio files. After that, you can add songs.

7. Install [the worker on a laptop](install-laptop.md). Until then, the songs wait.

8. If you like, put Armonic on the home screen of your phone. It then opens like an app, without the browser's bars, and leaves more room for the notes. On an iPhone, open Armonic in Safari, tap **Share** and then **Add to Home Screen**. In Chrome on Android, **Add to Home screen** is in the menu.

## The folder for the audio files

You choose this folder in the app, under **Settings**. The installation only says which part of the server Armonic may use. That part is called `AUDIO_ROOT`, and Armonic sees nothing else on the server.

To use another disk or a network drive, make a folder for Armonic on it. The user with the number 1000 needs to be able to write there. Then name the folder in `/opt/armonic/.env`:

```bash
sudo mkdir /mnt/drive/armonic && sudo chown 1000:1000 /mnt/drive/armonic
echo AUDIO_ROOT=/mnt/drive/armonic | sudo tee -a /opt/armonic/.env
```

If Armonic runs already, this is how it finds out. `flock` makes sure that you and the updater don't get in each other's way:

```bash
cd /opt/armonic && flock .update-lock docker compose up --detach
```

In the app, you can then use this folder itself or any folder inside it, such as `/mnt/drive/armonic/stems`. You can also name a larger part of the server, such as `/mnt`, to have more to choose from. Armonic can then see and change everything else in there too, though.

- **If you choose another folder later,** new songs go there. The others stay where they are and still work, as long as Armonic may use both folders.
- **If you'd rather move everything,** move the contents of the old folder to the new one on the server, and then choose the new one in the app. Armonic finds the songs there.
- **If the drive loses its connection,** Armonic says so and takes no new songs. It recognises its folder by the file `armonic-folder.txt`, so leave that file there.

## Copies of the database

Every night at three o'clock UTC, Armonic copies its database to `database-copies` in the folder with the audio files. It keeps the last 14 copies. This is how you go back to one of them:

```bash
cd /opt/armonic && flock .update-lock docker compose stop updater app
sudo rm -f armonic-data/armonic.db*
sudo cp /mnt/drive/armonic/stems/database-copies/armonic-2026-12-25.db armonic-data/armonic.db
sudo chown 1000:1000 armonic-data/armonic.db
flock .update-lock docker compose up --detach
```

Songs that you added after that night are then missing in the list, but their files are still in the folder.

## Updates

The updater looks for a new version every two minutes and installs it. It only accepts versions that GitHub built and signed from the `main` branch.

Before each update it copies the database. If the new version doesn't start properly, or the server loses power in the middle of the update, the previous version returns with that copy, and Armonic shows a message. The version that failed isn't tried again.

| To find out | Look at |
|---|---|
| what the updater did | `docker logs updater-armonic` |
| why a version didn't start | `/opt/armonic/updates/failed.log` |

To try a failed version once more, delete `/opt/armonic/updates/failed.json`.

The updater replaces the app, but not the two files from step 1. When they change, download them again and run `flock .update-lock docker compose up --detach`.

## What's in the folder

| | |
|---|---|
| `armonic-data/` | Armonic's database |
| `audio/` | The audio files, unless you chose another place for them |
| `ts/` | The login to Tailscale. Keep it private. |
| `.env` | The installed version, the key for the laptop, and `AUDIO_ROOT` if you set it. Keep it private. |
| `updates/` | What went wrong with the last update, if anything |
| `before-update/` | Only there during an update: what's needed to go back |

To stop Armonic for a while, run `docker compose stop`. Stopping only the app isn't enough, because the updater starts it again. To remove Armonic, run `docker compose down`, delete the folder, and remove the machine from Tailscale's list. Audio files on another drive stay there until you delete them.
