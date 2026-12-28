# Stage 3: watch the notes of a song, and study it

Status: **approved by the owner on 28 December 2026, and finished**

At the end of this stage, the owner can open a finished song and study it. Its notes fall onto a keyboard while they hear the original, the MIDI piano or both. They can slow the song down without changing its pitch, and repeat a passage.

Each line becomes one end-to-end test and one title card in the video. Lines marked with * go beyond [the plan](../plan.md). The owner approved them all in [issue 16](https://github.com/freestingo/armonic/issues/16).

## The falling notes

| | Criterion |
|---|---|
| N1 | When I open a finished song from the list, I see its notes fall onto a full 88-key piano. Each note reaches its key at the moment it sounds. |
| N2 | While a key is held, it's lit. If its note rings on because of the pedal, the key stays lit faintly. I also see whether the pedal is down. |
| N3 | A thin strip shows the whole song and where I am in it. When I click or drag on it, I jump there. |
| N4* | The harder a note was struck, the stronger its colour. |
| N5* | Every C on the keyboard shows its name. When I point at a falling note, I see its name too, such as F♯4. |

## Playing

| | Criterion |
|---|---|
| T1 | I can play a song, pause it and go on from the same place. Stop takes me back to the beginning. |
| T2 | One click takes me back five seconds, also while the song plays. |
| T3 | I can change the speed between 25% and 200% while the song plays, and the pitch stays the same. |
| T4 | The original and the MIDI piano stay within 20 ms of each other, at every speed and also after pausing, jumping and looping. |
| T5 | I can mark the beginning and the end of a passage. It repeats without a gap until I turn that off. |
| T6* | The space bar plays and pauses, and the arrow keys jump five seconds back or forward. |
| T7* | When I switch to another tab, the music goes on without stumbling. When I come back, the notes are where they should be. |

## What I hear

| | Criterion |
|---|---|
| V1 | I can set the volume of the backing track, the isolated piano and the MIDI piano separately while a song plays. For solo piano, there are two sliders instead: original and MIDI piano. |
| V2 | The MIDI piano plays each note as hard and as long as it was played, and lets it ring while the pedal is down. |
| V3 | I can click any key and hear it, also while a song plays. |
| V4* | One click on the name of a sound turns it off or on again, so that I can quickly compare the original with the MIDI piano. |
| V5* | Armonic remembers the volumes for the next song. |

## Long songs and broken connections

| | Criterion |
|---|---|
| W1* | A song of 30 minutes starts to play within two seconds, just like a short one, because Armonic loads the sound in pieces. |
| W2* | If the connection breaks while a song plays, the music waits and I see why. When the connection is back, I can go on from the same place. |

## The checks

| | Criterion |
|---|---|
| C2 | The ten seconds of music that go through the real models on every PR also have to play in the study view, with the original and the MIDI piano together. |

### Notes

For a mix, "the original" is the backing track and the isolated piano together, because they add up to exactly the original.

In N1, the moment a note sounds is when someone hears it. Browsers prepare their sound ahead, by about 50 ms on a laptop and more with wireless headphones, so the picture waits for that long. The test allows a difference of 40 ms.

T4 is measured with a recording made for it, whose notes begin clearly. In real songs, the MIDI piano also repeats the laptop's own mistakes, if it wrote down a note a little too early or too late.

At another speed, a recording has a faint shadow before each attack. So T4 counts from the moment when a click has reached a quarter of its strength. Each click also has to arrive in one piece.

In T3, the MIDI piano plays its notes later and longer when the song is slower, but each of them sounds as natural as always.

In T5, a mark moves to the beginning of the nearest note, because nobody clicks at exactly the right moment. If there's no note within a quarter of a second, it stays where it is. While a passage repeats, Stop goes back to its beginning. A second test marks a long passage, because its beginning was played long before its end.

W1 is measured without a slow connection in between.

For T7, the test imitates what a browser does to a hidden tab, because the browser for the tests never hides one. A trial with a really hidden tab in Chrome showed the same on 28 December 2026.

In W2, the song goes on for as long as there's sound left, which can be half a minute. Then it waits, and goes on by itself as soon as it can.

Only files in the FLAC format can be cut into pieces without losing anything. For a mix, the laptop has always made them. From the second PR on, it also saves solo piano that way. Solo piano that was done before goes through the laptop once more. That happens by itself.

## What the owner needs to do

At the end, listen to a few real songs at half speed and decide whether they sound good enough. A test can measure whether everything is in time, but not whether it sounds nice. The owner did that on 28 December 2026, on the laptop and on a phone: the recording and the MIDI piano sound great at all speeds.

Nothing needs to be installed. Armonic and the worker on the laptop update themselves.

## Order of work

| PR | Contents | Criteria |
|---|---|---|
| 1 | The falling notes with the MIDI piano | N1 to N5, T1, T2, T6, V2, V3 |
| 2 | The original next to the MIDI piano, loaded in pieces | V1, V4, V5, W1, W2, T7, C2 |
| 3 | Speed and loops | T3, T4, T5 |

## Not in this stage

- Renaming songs and the phone layout (stage 4)
- Colours for the left and right hand, chord names, a beat grid and editing notes (later, see the plan)
- More accurate notes, which change how the laptop writes them down and not how they're shown
