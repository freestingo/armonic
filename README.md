# Armonic

Armonic turns the piano part of any recording into MIDI and shows it as notes falling onto a keyboard, so you can study every note. You host it yourself and reach it through [Tailscale](https://tailscale.com).

You can add songs, get their piano as MIDI, and watch the notes fall onto a keyboard while you hear the original, the MIDI piano or both. You can also slow a song down, repeat a passage of it, or give it another name. On a phone, everything fits on the small screen and works with your fingers, and you can put Armonic on your home screen like an app. That's version 1. [The plan](docs/plan.md) explains what may come later, and why everything is as it is.

## Install it

[These steps](docs/install.md) put Armonic on your own server. [These](docs/install-laptop.md) install the worker on a laptop, which isolates the piano and writes down its notes. If the laptop has a graphics card from NVIDIA, that takes a little longer than the song. Otherwise, it's nine times as long. Both keep themselves up to date.

## Work on it

You need Node 26, [pnpm](https://pnpm.io) and Docker.

```bash
pnpm install
pnpm dev
```

The app is then at <http://localhost:3000>.

## Test it

```bash
pnpm check       # types, style, shell scripts, workflows, Dockerfiles, unit tests and package rules
pnpm image       # builds the Docker image
pnpm test:e2e    # tests that image in two browsers
```

`pnpm fix:style` and `pnpm fix:shell` repair what `pnpm check` says about the style. If you commit something, that happens to most files by itself, because `pnpm install` tells git to use the hook in `.githooks/`.

The first time, `pnpm exec playwright install chromium webkit` gets these two browsers. WebKit can't play any sound on Windows, so its test only runs on Linux and macOS, and on GitHub for every PR.

The worker that isolates the piano and writes down its notes is a Python program in `worker/`. It has its own commands, which only need Docker:

```bash
pnpm check:worker    # types, style and unit tests
pnpm image:worker    # builds its Docker image
pnpm test:models     # sends ten seconds of music through both images, with the real models
pnpm test:laptop     # installs the worker on a throwaway laptop and updates it there
```

The first time, `pnpm test:models` downloads one of the models (700 MB) to `~/.armonic/models`.

There's another version of the worker for laptops with Linux and a graphics card from NVIDIA. On such a laptop, you can try it on the real card, after `pnpm image` and `pnpm image:worker`:

```bash
pnpm image:nvidia    # builds that version, which takes 10 GB
pnpm test:card       # measures how fast it is, and whether it gives way to other programs
```

## How it's made

An AI writes the code, and a person decides what gets merged. Each feature starts as a list of plain sentences that say what it should do. Every sentence becomes a test, and nothing is merged until all tests pass and the owner has seen that it works.

## Licence

[MIT](LICENSE)

`src/components/ui/`, `src/shadcn.css` and `.claude/skills/shadcn/` come from [shadcn/ui](https://github.com/shadcn-ui/ui), which has the [same licence](https://github.com/shadcn-ui/ui/blob/main/LICENSE.md).
