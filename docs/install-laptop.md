# Install the worker on a laptop

The worker isolates the piano of your songs and writes down their notes. It doesn't have to run all the time. While the laptop is off or asleep, songs wait.

You can install it on more than one laptop. When one of them drops out, another one takes over. On Linux, it can also use a graphics card from NVIDIA, which makes it several times as fast. [A section of its own](#on-linux-with-a-graphics-card) explains how to install it there.

You need:

- Armonic on [a server](install.md)
- a laptop or another computer with four processor cores from Intel or AMD, 16 GB of memory and 5 GB of free space
- [Docker Desktop](https://docs.docker.com/desktop/) and [Tailscale](https://tailscale.com/download) on it

The commands are for PowerShell on Windows. On Linux, write `curl` instead of `curl.exe`, and make the file `.env` with any editor.

## Steps

1. In Docker Desktop, open **Settings**, then **General**, and switch on **Start Docker Desktop when you sign in to your computer**.

2. Create a folder for the worker and download its two files:

   ```powershell
   mkdir ~/armonic-worker
   cd ~/armonic-worker
   curl.exe -fsSLO https://raw.githubusercontent.com/freestingo/armonic/main/deploy/laptop/compose.yaml
   curl.exe -fsSLO https://raw.githubusercontent.com/freestingo/armonic/main/deploy/laptop/update.sh
   ```

3. Tell the worker where Armonic is, with your own address:

   ```powershell
   Set-Content .env "ARMONIC_URL=https://armonic.<your tailnet>.ts.net"
   ```

4. Get the key for the laptop. This command prints it on the server:

   ```bash
   docker exec app-armonic env | grep LAPTOP_KEY=.
   ```

   If it prints nothing, Armonic doesn't know the key yet. Run `cd /opt/armonic && flock .update-lock docker compose up --detach` there, and try again. That restarts Armonic, so do it while nobody is adding a song.

   Back on the laptop, open the file with `notepad .env` and add that line at the end. Keep it private, because whoever has it can fetch your songs.

5. Give the laptop a name. Add one more line to the same file, such as `LAPTOP_NAME=Kitchen laptop`, and save it. Armonic then shows which laptop is working on a song. **Every laptop needs a name of its own,** because Armonic tells them apart by it.

6. Start it:

   ```powershell
   docker compose up --detach updater
   ```

   The updater then downloads the worker, which takes a few minutes. `docker logs updater-worker-armonic` tells when it runs, and `docker logs worker-armonic` whether it has found Armonic. Songs that are waiting then get processed, one after the other. Before the first mix, the worker downloads the model that isolates the piano (700 MB).

From now on, it starts by itself together with Docker Desktop.

## On Linux, with a graphics card

While a laptop with a graphics card is ready, it gets all the songs, and the others rest. On a GeForce GTX 1050 Ti, a mix takes a little longer than the song itself, instead of nine times as long.

You need:

- a GeForce GTX 900, 10 or 16, or an RTX 20, 30 or 40, with at least 4 GB of memory. The RTX 50 series doesn't work yet
- NVIDIA's driver for it, version 525 or newer. It works if `nvidia-smi` shows a table with the name of the card
- [Docker Engine](https://docs.docker.com/engine/install/) instead of Docker Desktop, which can't use the card on Linux
- the [NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/install-guide.html), so that Docker finds the card
- 16 GB of memory, 25 GB of free space, and [Tailscale](https://tailscale.com/download)

1. Check that Docker can use the card. This has to show the same table as `nvidia-smi`:

   ```bash
   docker run --rm --gpus all ubuntu nvidia-smi
   ```

2. Create a folder for the worker and download its three files:

   ```bash
   mkdir ~/armonic-worker && cd ~/armonic-worker
   curl -fsSLO https://raw.githubusercontent.com/freestingo/armonic/main/deploy/laptop/compose.yaml
   curl -fsSLO https://raw.githubusercontent.com/freestingo/armonic/main/deploy/laptop/compose.nvidia.yaml
   curl -fsSLO https://raw.githubusercontent.com/freestingo/armonic/main/deploy/laptop/update.sh
   ```

3. Create the file `.env` there with these four lines, for example with `nano .env`. The address, the key and the name are explained in steps 3 to 5 [above](#steps). The last line adds the graphics card:

   ```bash
   ARMONIC_URL=https://armonic.<your tailnet>.ts.net
   LAPTOP_KEY=<the key from the server>
   LAPTOP_NAME=<a name of its own>
   COMPOSE_FILE=compose.yaml:compose.nvidia.yaml
   ```

4. Start it:

   ```bash
   docker compose up --detach updater
   ```

   The updater then downloads the worker. That's about 4 GB, so it takes longer than on other laptops, and so does every update. `docker logs updater-worker-armonic` tells when it runs, and `docker logs worker-armonic` whether it has found Armonic. Before the first mix, the worker downloads the model that isolates the piano (700 MB).

From now on, it starts by itself together with Linux.

If the worker is already installed there without the graphics card, download `compose.nvidia.yaml` into its folder, add the line with `COMPOSE_FILE` to its `.env`, and run `docker compose up --detach`. The updater then replaces the worker by the version for graphics cards.

**Other programs come first.** As soon as one of them needs the card, the worker leaves it, and another laptop goes on with the song. Half a minute later, it begins to look whether the card is free again. While it's working, the card gets hot and the fan loud, as with a game.

**If the driver is missing,** the worker can't start, and other laptops do the songs. That can happen after an update of Linux. `docker logs updater-worker-armonic` then says that something is wrong with NVIDIA's devices, and `nvidia-smi` doesn't show the table any more. Once the driver works again, the worker starts by itself within two minutes.

## While it works

The worker uses three processor cores at most, so one of four stays free for you. If the laptop falls asleep in the middle of a song, the work goes on when it wakes up. If you restart it, only the step that it was working on starts over.

The work doesn't keep the laptop awake. Without a graphics card, a song needs about nine times its own length, so you may want to let the laptop stay on for longer in the power settings of Windows, at least while it's plugged in.

To pause it, run `docker compose stop` in its folder. It goes on after `docker compose start`, or when Docker Desktop starts the next time.

## Settings

They are in the file `.env`. After a change, run `docker compose up --detach`. If the worker is busy with a song, its current step starts over.

| | |
|---|---|
| `ARMONIC_URL` | The address of Armonic |
| `LAPTOP_KEY` | The key from the server |
| `LAPTOP_NAME` | What Armonic calls this laptop. No other one may have the same name. After a change, Armonic can mention the old name for up to a week when it waits for a laptop. |
| `CORES` | How many processor cores the worker may use. Without this line, it's three. Choose one less than your computer has. |
| `COMPOSE_FILE` | The files that describe the installation. Only a laptop with a graphics card needs this line. |
| `MODELS_FOLDER` | A folder on this computer for the model that isolates the piano, such as `C:\Users\you\models`. Without this line, Docker keeps it. If you have a copy of the model, put its two files into a folder called `bs-roformer-sw` in there, and nothing gets downloaded. |

## Updates

The updater looks for a new version every two minutes. It only accepts versions that GitHub built and signed from the `main` branch. If the worker is busy, the new version waits until the song is over. If it doesn't start properly, the previous version returns, and the one that failed isn't tried again.

| To find out | Look at |
|---|---|
| what the worker is doing | `docker logs worker-armonic` |
| what the updater did, and why a version didn't start | `docker logs updater-worker-armonic` |

If you don't want to wait for the end of a song, run `docker restart worker-armonic`. The new version then takes over, and the current step starts over.

The updater replaces the worker, but not the files that you've downloaded. When they change, download them again and run `docker compose up --detach`. If it says that a setting is missing, add it to the file `.env`. They are all in the table above.

## Remove it

Run `docker compose down --volumes` in its folder, and delete the folder. If you've chosen a `MODELS_FOLDER`, that one stays. This frees the space that the program itself takes up:

```bash
docker image rm --force $(docker image ls --quiet ghcr.io/freestingo/armonic-worker)
```
