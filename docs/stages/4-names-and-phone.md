# Stage 4: rename songs, and use Armonic on a phone

Status: **approved by the owner on 28 December 2026, and finished**

At the end of this stage, the owner can give songs better names, and study them on a phone too. They put it on the music stand, everything fits on the screen, and they can use it with their fingers. With this stage, version 1 is complete.

Each line becomes one end-to-end test and one title card in the video. Lines marked with * go beyond [the plan](../plan.md). The owner approved them all in [issue 20](https://github.com/freestingo/armonic/issues/20).

## Renaming songs

| | Criterion |
|---|---|
| E1 | I can give a song another name. It then appears in the list, in the study view and in the names of the files that I download. |
| E2* | I can do that while the laptop works on the song, and the work goes on. My other devices show the new name by themselves. |

## The study view on a phone

| | Criterion |
|---|---|
| M1 | When I hold my phone sideways, the whole study view fits on it without scrolling: the buttons, the strip, the falling notes and the keyboard. The notes get about half of the height. |
| M2 | The volumes and the speed open with a tap. They lie over the falling notes, and the song goes on, so I hear every change at once. |
| M3* | The keyboard only shows the part that the song uses, so that its keys are as wide as possible. |
| M4* | With two fingers, I can make the keys wider or narrower, and move them sideways. |
| M5 | I can play chords with several fingers. |
| M6* | A tap on the falling notes pauses the song, and another one goes on. When I leave my finger on a note, I see its name. |
| M7 | When I hold my phone upright, the study view fits on it too, with everything in it. |

## Everything else on a phone

| | Criterion |
|---|---|
| M8 | The list of songs has the whole screen, without a piano whose keys are too narrow to play. |
| M9 | Every button and every slider is large enough for a finger. Nothing is cut off, and nothing lies under the notch. |
| A1* | I can put Armonic on my home screen, with an icon of its own. It then opens without the browser's bars, which leaves more room for the notes. |

## Sound on a phone

| | Criterion |
|---|---|
| H1 | I hear a song on an iPhone, even if it's in silent mode. |
| H2* | While a song plays, the screen stays on. |
| H3 | If a call comes in, or if I lock the phone or open another app, the song pauses. Afterwards, one tap goes on from the same place. |
| H4* | If the phone has closed Armonic in the meantime, the song opens at the same place again, with the same speed and passage. |
| H5 | On a phone, all the sound of a song together never needs more than 250 MB of memory, however long the song is. |

## The checks

| | Criterion |
|---|---|
| C3* | Every PR also opens Armonic at the size of a phone in WebKit, the engine of Safari. So far, all tests only run in the engine of Chrome. |

### Notes

In E1, an empty name can't be saved. If Armonic can't be reached, I see that and can try again. A test of its own shows both.

M1 and M7 are tested at the size of an iPhone 13 Pro in Safari, which is 750 × 342 pixels sideways and 390 × 664 upright, and on a smaller phone.

In M3, at least two octaves are visible, so that everyone can tell where on the piano they are. In M4, the two fingers are on the falling notes, because on the keys they play.

M5 comes from [stage 1](1-foundation.md#not-in-this-stage), which left it for the phone layout.

In M9, large enough means at least 44 pixels wide and high. That's [Apple's standard size](https://developer.apple.com/design/human-interface-guidelines/accessibility). The keys of the piano don't count, because M3 and M4 are about them. Safari itself keeps a page away from the notch, unless the page asks for the whole screen.

In A1, nothing lies under the notch either. Armonic doesn't ask for the whole screen, so the phone keeps it away from there. Apps that do ask run into [mistakes of iOS 26 and 27](https://bugs.webkit.org/show_bug.cgi?id=336512).

H1 to H3 depend on the phone itself. Tests can only imitate that, so a real phone has the last word. The imitation does what the source code of WebKit says, and what the owner's iPhone has shown.

H2 also works on a laptop.

In H3, "or open another app" was added on 28 December 2026, after the owner had tried the phone layout. On a laptop, the music goes on behind another tab, as T7 of [stage 3](3-study-view.md) says. If I tap "Play" during a call, I see why there's nothing to hear, and the song goes on by itself after the call.

In H4, it doesn't matter whether Safari loads the page again or I open Armonic from the home screen. When I go back to the list of songs, I've left the song. The next time, it begins at its beginning, at 100%.

In H5, everything counts that the browser keeps as opened sound: all recordings of the piano, and the part of the song that's ready. The test asks the browser itself.

On a laptop, the layout and the keyboard stay as they are. If it has a touchscreen, fingers do the same there as on a phone: a tap on the falling notes pauses the song, and two fingers change the width of the keys.

## What the owner needs to do

Before they merge the second and the third PR, they try them on their phone. The AI starts the new version on the laptop, and they open a link through Tailscale. It has songs of its own, so nothing happens to theirs. They did that on 28 and 29 December 2026, and everything works.

Nothing needs to be installed.

## Order of work

| PR | Contents | Criteria |
|---|---|---|
| 1 | New names for songs | E1, E2 |
| 2 | The layout for phones | M1 to M9, C3 |
| 3 | Sound on a phone, and the home screen | H1 to H5, A1 |

## Not in this stage

- More accurate notes. The owner wants to add ideas of their own to that proposal first
- Colours for the left and right hand, chord names, a beat grid, sheet music and editing notes (later, see the plan)
- A layout of its own for tablets
