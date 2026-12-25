# Armonic

Armonic turns the piano part of any recording into MIDI and shows it as notes falling onto a keyboard, so you can study every note. You host it yourself and reach it through [Tailscale](https://tailscale.com).

It's at an early stage: you can collect songs and play a piano, and the part that turns songs into MIDI works. Installing that part on your laptop comes next. [The plan](docs/plan.md) explains what's coming and why.

## Install it

[These steps](docs/install.md) put Armonic on your own server, where it keeps itself up to date.

## Work on it

You need Node 26, [pnpm](https://pnpm.io) and Docker.

```bash
pnpm install
pnpm dev
```

The app is then at <http://localhost:3000>.

## Test it

```bash
pnpm check       # types, style, unit tests and package rules
pnpm image       # builds the Docker image
pnpm test:e2e    # tests that image in a browser
```

The worker that isolates the piano and writes down its notes is a Python program in `worker/`. It has its own commands, which only need Docker:

```bash
pnpm check:worker    # style and unit tests
pnpm image:worker    # builds its Docker image
pnpm test:models     # sends ten seconds of music through both images, with the real models
```

The first time, `pnpm test:models` downloads one of the models (700 MB) to `~/.armonic/models`.

## How it's made

An AI writes the code, and a person approves every change. Each feature starts as a list of plain sentences that say what it should do. Every sentence becomes a test, and nothing is merged until all tests pass and the owner has seen that it works.

## Licence

[MIT](LICENSE)
