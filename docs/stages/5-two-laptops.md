# Stage 5: two laptops, one of them with a graphics card

Status: **approved by the owner on 31 December 2026. Every criterion is met. What's left is to install the worker on the second laptop.**

So far, one laptop does all the work, on its processor. At the end of this stage, a second one with an NVIDIA graphics card does the songs, in about a seventh of the time. The first one steps in when the second one can't work.

Each line becomes one end-to-end test and one title card in the video. Lines marked with * go beyond what the owner had asked for. The owner approved them all in [issue 28](https://github.com/freestingo/armonic/issues/28), and decided that the laptop with the graphics card comes first, instead of both laptops always working.

## Two laptops

| | Criterion |
|---|---|
| B1 | When both laptops are ready, the one with the graphics card does the songs, one after the other. The other one rests. |
| B2 | When the laptop with the graphics card is off, asleep, offline or busy with something else, the other one does the songs. |
| B3 | If a laptop drops out in the middle of a song, the other one takes over after half a minute. Only the step that it was working on starts over. |
| B4 | If a laptop comes back after the other one has taken over its song, only one of them goes on: the one that will be done first. Their files never get mixed up. |
| B5 | As long as one laptop can work, the app doesn't bother me with the other one. If none can, it says why, for each of them. |
| B6* | I give each laptop a name when I install the worker, and see which one is working on a song. |

## The graphics card

| | Criterion |
|---|---|
| G1 | With a graphics card like mine, a GTX 1050 Ti, a 4-minute mix is done in about five minutes instead of 35. |
| G2 | The notes are as good as without a graphics card, and the backing track and the isolated piano still add up to exactly the original. |
| G3 | When another program needs the graphics card, Armonic leaves it at once, so that the other program isn't disturbed. The other laptop goes on with the song. Once the card is free, Armonic uses it again. |
| G4 | I can install the worker for the graphics card on a laptop with Linux, following written steps. It starts by itself after a restart, and updates itself like on the first laptop. |
| G5* | The laptop without a graphics card doesn't have to download more than before. |

### Notes

In B1, if the slower laptop has begun a song, it also finishes it. The faster one takes the next song.

In B3, the other laptop asks for work every five seconds, so it can take a few seconds more than half a minute.

In B4, each laptop says how much longer it needs, and Armonic compares that. Until a step is done, each laptop's files have a folder of their own.

In B5, Armonic knows the laptops that have been in touch since it started, and within the last week. After an update, it doesn't remember a laptop that is switched off. If no laptop has been in touch yet, it only says that it waits for the laptop.

In B6, a laptop whose worker was installed before that has no name yet. It goes on like that until its owner gives it one, as described in [the installation](../install-laptop.md#updates).

G1 needs the real card, so no test on GitHub can show it. The same goes for the card's part of G2 and G3. The real laptop shows them with `pnpm test:card`, and every change to that part needs a new trial there. In the one on 31 December 2026, the mix was done after 4 minutes and 45 seconds, and all notes were the same with and without the card. Another program was 98% as fast next to Armonic as without it. That was a small one made for this trial, and the music was made for tests too.

In G3, the worker notices another program by the memory that it takes from the card. Programs that only wait for something to do, and the desktop, may keep up to 1 GB, and Armonic works next to them. If a program has ended, it can take half a minute until Armonic uses the card again.

In G4, the laptop needs NVIDIA's driver and the NVIDIA Container Toolkit first. If the driver is missing for a while, such as after an update of Linux, the other laptop does the songs, and the worker starts again by itself once the driver is back.

In G5, the worker's packages took 1,346 MB before there was a version for graphics cards, and take exactly as much now.

## What the owner needs to do

1. Give the first laptop a name. That can wait until there's a second one.
2. After the second PR, install the worker on the second laptop once, following written steps.

## Order of work

| PR | Contents | Criteria |
|---|---|---|
| 1 | One Armonic, several laptops | B1 to B6 |
| 2 | The worker uses a graphics card | G1 to G5 |

After the first PR, everything goes on as before, with one laptop.

## Not in this stage

- Both laptops at the same time. The slower one would only save time if about eight songs or more were waiting. Before that, its song would be done sooner if it waited for the faster laptop
- Moving a song to the faster laptop, once the slower one has begun it
- Using the processor while the graphics card is busy. If the other laptop is away at that moment, songs wait until one of them is ready
