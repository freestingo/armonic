# Armonic: plan for version 1

Agreed on 24 December 2026. This is the reference for what gets built and why. The acceptance criteria are in [stages/](stages/), one file per stage.

In this document, "the owner" is the person who runs Armonic and approves changes, and "the AI" is the Claude session that writes them.

## What Armonic does

Armonic turns the piano part of a recording into MIDI and shows it as notes falling onto a keyboard, so that every note can be studied. It is self-hosted and reachable only through Tailscale. There is one shared library and no login: anyone who can open the app can see, export and delete every song.

## Scope

In version 1:

- Upload a song of up to 30 minutes and say whether it is solo piano or a mix. A mix is first split into piano and everything else. Solo piano goes straight to transcription.
- Watch the notes fall onto a full keyboard, with a thin strip showing the whole song for jumping around. The view shows which keys are pressed, which notes still ring on the sustain pedal, and whether the pedal is down.
- Play, pause, resume, stop, rewind, change speed without changing pitch, and loop a passage.
- Set the volume of the backing track, the isolated piano and the MIDI piano separately. Solo piano songs have two sliders instead: original and MIDI.
- Click any key to hear it. The MIDI piano and the keys use recorded piano samples that respond to velocity.
- Export the backing track, the isolated piano and the MIDI file.
- Rename and delete songs, and retry failed jobs.

Later: editing notes, sheet music, colours for the left and right hand, chord names, a beat grid, picking songs from a music server's library, and using MuScriptor to remove notes played by other keyboards.

## How it fits together

```mermaid
flowchart LR
  B["Browser on a laptop or phone"] -- "Tailscale" --> W
  subgraph VPS
    W["Web app"] --- D[("SQLite database")]
    W --- F[("Audio folder")]
  end
  subgraph Laptops["One or more laptops"]
    K["Worker"]
  end
  K -- "asks for jobs, sends results" --> W
```

| Part | Runs on | Built with |
|---|---|---|
| Web app and server | VPS, in Docker with a Tailscale sidecar | TanStack Start (client-rendered) and Query, Nitro, React, TypeScript, Tailwind, shadcn/ui |
| Database | The VPS's own disk, because SQLite is unreliable on network drives | SQLite through Drizzle |
| Audio folder | A folder that the owner chooses in the app, such as one on a network drive. The installation says which part of the server Armonic may use | Originals as uploaded, stems as FLAC |
| Worker | The owner's laptops, in Docker. It uses each laptop's own Tailscale | Python, `audio-separator`, Transkun |

### What happens to a song

1. The upload is stored unchanged, along with the uploader's Tailscale name, and waits for the worker.
2. For a mix, the worker isolates the piano. The backing track is the original minus the isolated piano, so the two always add up to the original.
3. The worker transcribes the piano into MIDI, including velocity and pedal. It also saves the recording of solo piano as FLAC, whatever it was before, because the study view needs files that can be cut into pieces.
4. The song opens in the study view. The transcription is never changed afterwards, so note editing can be added later as a separate layer.

### Rules for jobs

- The worker asks the server for work and identifies itself with a secret token. The server never connects to the worker.
- Each step is saved when it finishes. If the worker restarts, only the current step is repeated.
- Several laptops can have a worker. While one with a graphics card is ready, the others only finish songs that they have begun. Laptops that are equally fast share the songs.
- Armonic tells laptops apart by their names, which the owner chooses during the installation. After a week without a word, it forgets a laptop.
- After half a minute without a word, a laptop counts as away, and another one starts the current step again. If the first one comes back, the one that will be done first goes on.
- Until a step is done, each laptop's results wait in a folder of their own. That's why they never get mixed up.
- When no laptop can work, the job pauses and carries on afterwards. The app says which laptop it is waiting for, and why.
- A failed job shows the reason and can be retried.
- If the app and the worker have versions that don't match, jobs wait and the app says why.

## Separation and transcription

Accuracy matters more than speed. Processing may take hours.

**Separation uses BS-RoFormer SW**, run through the MIT-licensed `audio-separator` library.

- It replaced Demucs after a listening test on "Brother to Brother", a dense song with both piano and keyboards. Demucs' piano stem was almost silent in six of the seven places sampled. RoFormer's was far better and kept the pads and strings out.
- It takes eight times as long as the song on the owner's laptop (4 cores, no NVIDIA GPU), so about 32 minutes for 4 minutes of music. That was measured in Docker, with a whole song of 7:19. It needs about 1.5 GB of memory, and up to 4 GB for the longest songs.
- Armonic takes the model from the library, but feeds it itself. The library changes the volume of what it returns, so the two parts would never add up to the original. It would also need over 7 GB of memory for a song of 30 minutes, and couldn't say how far it is.
- The two parts have the same rate and the same number of bits as the original, up to 24. MP3 and similar files count as 16-bit. That's what makes "exactly" possible.
- Its original trainer is unknown and it has no stated licence, so the weights never go into the repo or a Docker image. The worker downloads them when it needs them for the first time, and checks them: 699,412,152 bytes, SHA-256 `24e7d35ee9c64415673d3fd33e06a67cac2c103c5df6267ba1576459c775916e`. Their original download page is gone, so the owner should keep a private copy.
- The model is a setting, so a better one can replace it without a rewrite.

**Transcription uses Transkun 2.0.1** (MIT) with its default checkpoint.

- It has no quality setting. The default checkpoint records how long each key is held separately from the pedal, which the study view needs.
- It hears the pedal by the other strings, which hum along while they are free. Without that hum, it finds hardly any pedal.
- How long a key was held is its weakest point. In the first measurements, it was off by a tenth of a second on average.
- It takes about 3 minutes for a 4-minute song. It doesn't run with the newest versions of PyTorch any more.
- It writes down whatever it hears in the piano track. If a fast tremolo effect makes the volume swing, a held chord turns into many short notes. That happens in one passage of "Brother to Brother".

**On a graphics card from NVIDIA,** the same models run with the same settings.

- On a GeForce GTX 1050 Ti, both of them together take 1.1 times as long as the song, instead of almost nine times. With everything around them, a 4-minute mix is done after 4 minutes and 45 seconds. The result is the same: in the first trial, all 372 notes were identical, and the isolated piano differed by less than a seventh of the smallest step in a 16-bit file. They need up to 1.4 GB of the card's memory.
- The worker for it is a version of its own, made from the same files. It takes 10 GB instead of 2, because it has PyTorch with CUDA. That's CUDA 12.6, because PyTorch has given up cards as old as this one for newer versions.
- Other programs come first. The process that does a step looks 20 times a second how much of the card's memory is in use by others. If it's 300 MB more than at the beginning, the process ends itself. Nothing else gives back all the memory as fast, which takes about a second. Armonic hears about it right away, so that another laptop can go on with the song. After half a minute, the worker begins to look whether the card is free again. That's when others use less than 1 GB.
- If the card or its driver doesn't work, this version doesn't use the processor instead. That would be slow without anyone knowing why. It stops with a message, Docker starts it again, and another laptop does the songs meanwhile.

## Study view and sound

- The laptop came first. On a phone, the same page has a layout of its own: one line of buttons, sliders that open over the falling notes, and only the part of the keyboard that the song uses. Two fingers on the notes change that part, and on the keys they play chords. Put on the home screen, Armonic opens without the browser's bars.
- On a phone, the song pauses as soon as nobody hears or sees it: during a call, when the phone is locked, or behind another app. Armonic then lets its sound sleep until the next touch. If it stayed awake, iPhones would sometimes play nothing at all afterwards. Phones also close pages in the background without telling them, so Armonic always remembers the place in the open song.
- Everything that makes sound runs off one audio clock. In the listening test, separate players drifted up to 128 ms apart, which sounds like doubled notes. The target is to keep the original and the MIDI within 20 ms of each other at every speed, checked by a test.
- The picture follows what can be heard, and not what the browser is preparing. On a laptop, that's about 50 ms later, and more with wireless headphones.
- Armonic plays the piano and the recording with its own small players. The browser's own player for audio files can't be kept in step with the MIDI piano. The speed changes with the core of `signalsmith-stretch` (MIT). At 100%, the recording doesn't go through it at all.
- Slowing a recording down blurs the beginnings of its notes, so that they come late. The MIDI file says when they are. So Armonic plays these moments at their natural speed, and what's between them a little slower instead. The library also never hears about a speed below 50%, because it would then make steady tones waver on purpose.
- A passage begins and ends right before a note, so that it repeats in rhythm. The next round is planned two seconds ahead, which leaves no gap. Its beginning stays loaded from the moment when it's marked, however long the passage gets.
- A recording at full volume sounds exactly like its file. Together with the MIDI piano, it could get too loud and distort. A limiter turns everything down for these moments only.
- The samples are the Splendid Grand Piano: public domain, four velocity layers. Armonic uses 116 of its recordings, one for about every third key, which are 11 MB to load and take about 310 MB of memory. All of them would have taken over 500 MB. A phone opens the softer ones with half of their samples, which saves 130 MB. Nothing gets lost by that: in 40 notes from low to high and from soft to hard, no part of the sound that anyone can hear differed by more than half a decibel. Armonic serves them itself instead of loading them from a public site. If four layers aren't expressive enough, the Salamander Grand Piano has 16 and is about ten times the size.
- Audio is loaded in pieces. A 7-minute stereo track takes about 155 MB once decoded, which is too much for a phone when several tracks play together. The server cuts the laptop's FLAC files into pieces of about three seconds, and each of them is a complete file that every browser can open. The browser has half a minute of sound ready, so short gaps in the connection go unnoticed. On a phone, all of that together with the piano takes less than 250 MB.

## How a change gets made

1. **Criteria.** The owner approves them in plain sentences, in a GitHub issue, before any code exists.
2. **Tests first.** Each criterion becomes one end-to-end test with the same wording. The AI checks that it fails before the feature is built.
3. **Build.** The AI writes the feature and opens a PR.
4. **Clean run.** GitHub runs every test on a fresh machine and records the new ones, with sound and a title card for each criterion. Every push replaces the video.
5. **Second opinion.** A separate AI session that didn't write the code reviews the PR when it is ready, and again after fixes. It checks the code, whether the tests really prove the criteria, and whether any existing test was weakened. Serious findings block the merge, unless the owner overrules them.
6. **Approval.** The owner reads the second AI's report, compares the video with the criteria if there's something new to see, and merges.

PRs with nothing new to see, such as dependency updates, are approved on two things: a tour video of the main features, up to a minute long and recorded on every PR, and a plain-language summary from the reviewing AI.

The AI works on the owner's laptop or on Claude's cloud machines. All checks and tests run in the cloud. The laptop only skips the one in Safari's engine, which can't play sound on Windows. On the other hand, only the laptop reaches the owner's iPhone, real songs, server and worker. On the laptop, the AI has a GitHub identity of its own, a GitHub App with access to this repo only. In the cloud, it uses the owner's.

GitHub insists on a PR, on passing checks and on the second AI's review. It doesn't ask for the owner's approval, because nobody can approve a PR in their own name. That only the owner merges is an agreement, from [issue 27](https://github.com/freestingo/armonic/issues/27). `CLAUDE.md` says so. On the laptop and in single cloud sessions, the project's Claude settings also block the usual ways to merge. A Project doesn't read them, so there it rests on the instructions alone.

## Tests

- **App tests use a stand-in worker.** It uses the same API as the real worker but returns results prepared in advance. It can fail, stall or vanish on command.
- **Every PR also runs the real models once**, on a 10-second clip, from the upload to the finished files, and later to the study view. That takes about three minutes on GitHub, next to the other tests.
- **GitHub's machines have no graphics card.** There, the worker's version for cards goes through the same test with the real models, but on a processor. A stand-in for the card shows how the worker is installed, updates itself and gives way to other programs. How fast it is on a real card, whether the notes are the same there, and whether other programs really get the memory, only a laptop with such a card can show, with `pnpm test:card`. Every change to that part needs a new trial there.
- **Test songs are generated.** They start as MIDI written for the purpose, played with sampled instruments and mixed with drums, bass and pads. There is no copyright problem, and the right notes are known, so accuracy can be measured. [The pass mark](stages/2-upload-to-midi.md#the-pass-mark) comes from the first measurements.
- **Generated songs are cleaner than real ones.** They show when transcription gets worse, not how good it is on a dense recording. Before a model changes, the owner compares a few real songs by ear. Those stay on the laptop, outside the repo.
- **Videos have sound.** Playwright records silent video, so the page also records its own audio output and the two are merged. This works on a machine without a sound card. They are shown on GitHub Pages, from the `videos` branch, because GitHub doesn't let automated accounts attach files to a PR.

## Going live

- Merged changes go live by themselves. A script on each machine looks for a new image every few minutes, so GitHub never needs access to the VPS or the laptop.
- The image that ships is the one the tests ran against.
- GitHub signs each image, and the signature says which workflow and branch it came from. The machines only install images from the checks on `main`. Otherwise a PR could publish one and put it live before it's merged, because every branch may upload images.
- The script copies the database before each update. If the new version doesn't come up healthy, the previous image and database return and the app shows a notice.
- The worker only updates between songs. It locks a file for the whole song, and the updater needs the same lock. GitHub only publishes a new version of it if something in `worker/` has changed. The one for graphics cards belongs to the same package at GitHub, under the name `nvidia` instead of `latest`. The installation decides which of the two a laptop gets.
- The database is also copied to the audio folder every night, and copies are kept for 14 days.
- The first installation on each machine is done by hand.

## Rules for a public repo

- No secrets in the repo, in test results or in caches. Anyone can read all three.
- Claude's GitHub action only responds to people with write access, which is its default. The reviewer also needs the owner's permission in an Actions policy, because GitHub blocks its kind of trigger on public repos. `.github/policies/ai-reviewer.json` is a copy of that policy.
- No copyrighted music in the repo, the tests or the videos.
- No RoFormer weights in the repo or a Docker image.
- Dependencies have exact versions and must be at least a week old, because TanStack's npm packages were hijacked in May 2026 to steal credentials. This is a default, not a law. When waiting would cost real development or user experience, an exception is made on purpose. It names the exact version and the reason, and the PR mentions it. pnpm enforces this for the app, uv for the worker, and npm for tools that run with `npx`.
- The AI works from the current TanStack Start documentation, because version 1.0 only dates from October 2026. The piano roll, audio and job queue contain no framework code, so the framework could be replaced.

## Rules for the code

The owner set these on 29 December 2026.

- **All code is formatted, linted and checked automatically.** That's the TypeScript with its styles and settings, the Python of the worker, the shell scripts, the workflows and the Dockerfiles. `pnpm check` and `pnpm check:worker` do it, and GitHub does it for every PR. A warning counts as a mistake. A test notices if a new kind of file has no such check. Only the documents are left out, because they're texts.
- **Nothing is built twice.** If the browser, Node or a library that fits already does something, Armonic uses that, and it has no layers that only pass something on. Where it does build something itself, the code or this plan says why. No tool can check this, so the reviewing AI looks for it in every PR.
- **Everything on the screen comes from shadcn, except for the piano.** The keys, the falling notes and the strip above them belong to the piano, which doesn't depend on a framework, so they draw themselves. `pnpm check` rejects buttons, sliders, text fields and the like that are made by hand. shadcn's skill for agents is part of the repo, so that every AI that changes the screen follows the official guidance.

## Stages

| Stage | Result |
|---|---|
| 1. Foundation | The whole workflow, proven on a piano keyboard that can be clicked and heard |
| 2. Upload to MIDI | Upload and delete songs, let the laptop process them, download the backing track, piano and MIDI |
| 3. Study view | Falling notes, overview strip, pedal, original and MIDI together, speed, looping, volume sliders |
| 4. Finishing touches | Renaming songs, and studying them on a phone: its layout, touch and sound |
| 5. Two laptops | A second laptop with a graphics card does the songs in a seventh of the time, and the first one steps in when it can't |

## Decisions

| Decision | Instead of | Main reason |
|---|---|---|
| Models run on the laptop, the app on the VPS | Everything on the VPS, or a rented GPU | The VPS is too small, and audio stays on the owner's machines |
| The laptop with a graphics card does the songs, and the other one only steps in | Both of them always working | One slow song takes as long as seven fast ones, so the other one would hardly ever save time |
| Armonic leaves the graphics card as soon as another program needs it | Sharing it, or waiting for its turn | The owner's other programs shouldn't notice Armonic, and another laptop can go on with the song |
| Two versions of the worker | One for all laptops | What a graphics card needs takes several gigabytes, and is of no use to the other laptop |
| Of two laptops with the same song, the one that will be done first goes on | The one that has it now | The song is done as early as possible, whoever was away |
| RoFormer for separation | Demucs | Far better piano in the listening test |
| Our own loop around the separation model | The ready-made one of `audio-separator` | Both parts add up exactly, it needs far less memory, and it can say how far it is |
| MuScriptor left out | Using it for transcription | It has no velocity or pedal, and its weights are non-commercial |
| One shared library, no login | A library per person | Only trusted people have access, and Tailscale controls that |
| TanStack Start and SQLite | A .NET backend, or Next.js | One language from database to screen, and little need for server-rendered pages |
| Deliberate exceptions to the one-week rule for packages | No exceptions | The rule should protect the project, not hold it back. Nitro was the first exception |
| shadcn's components for everything but the piano | Our own, or the browser's | They look the same everywhere, work with a keyboard and a screen reader, and agents know them |
| Falling notes | A sideways piano roll | Keys are large enough to click and look like a real keyboard |
| A phone only shows the keys that a song uses | The whole keyboard | All 88 keys would be 14 pixels wide on it, and a finger needs 44 |
| On a phone, the song pauses when nobody sees it | Playing on in the background | The owner wants it that way. A laptop goes on behind another tab |
| A phone opens the softer piano recordings with half of their samples | Leaving out the ones that a song doesn't need | Every key still works, and nobody hears the difference |
| View-only | Editing notes in version 1 | Real use will show what kind of editing is worth building |
| Videos recorded from the tests | Videos filmed by the AI | They can't go out of date or show only what the AI chose |
| Public repo | Private with GitHub Pro | GitHub enforces the checks and runs the tests for free |
| A web page with the videos of each PR | Attaching them to the PR | GitHub only lets people attach files, and a person's token could also approve PRs |
| Automatic updates | Updating by hand | No chores, and both machines stay in step |
| Our own update script | A ready-made updater | It has to copy the database first and bring it back with the old version |
| The worker uses the laptop's own Tailscale | A Tailscale container next to it, like on the server | Containers in Docker Desktop reach the tailnet anyway, and there's less to install. On Linux, they only do if they use the laptop's own network |
| Development in the cloud too | Only on the laptop | It goes on while the laptop sleeps, and tasks don't slow each other down |
| An agreement that only the owner merges | GitHub asking for the owner's approval, as it did at first | In the cloud, the AI works in the owner's name, and nobody can approve their own PR. The tests and the second AI still have to pass |
| Upload to MIDI before the study view | The reverse | The worker is the riskiest part and is useful on its own |
| Our own player for recordings | The browser's ready-made one | It has to stay in step with the MIDI piano, and change the speed later |
| Only the core of the library that changes the speed | Its ready-made player | It has to follow the notes, and a passage has to repeat without a gap |
| The server cuts recordings into pieces | A second, smaller format for listening | Nothing gets lost, and finished mixes don't have to be processed again |
| The folder for audio files is chosen in the app | Only at installation | Not everyone has the same setup |
| Armonic only sees the part of the server that the installation names | Every folder on the server | A network drive often holds private files of other apps too |
| Songs of up to 30 minutes | No limit | A longer one would keep the laptop busy for more than three hours |

## Not proven yet

| Open point | Settled in |
|---|---|
| Whether an electric piano ends up in the piano stem | Stage 2 |
