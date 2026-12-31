# Stage 1: foundation, plus a piano you can click and hear

Status: **approved by the owner on 24 December 2026, and finished**

At the end of this stage, Armonic runs on the VPS and shows a piano that plays when clicked. More importantly, that small feature will have gone through the whole workflow described in [the plan](../plan.md): criteria, tests, video, AI review, approval and automatic update.

## The keyboard

Each line becomes one end-to-end test and one title card in the video. Lines marked with * go beyond the original feature list and are suggestions.

| | Criterion |
|---|---|
| K1 | When I open Armonic, I see a full 88-key piano, from the lowest A to the highest C, that fits my laptop screen without scrolling. |
| K2 | When I press a key with the mouse, I hear that note from a real piano recording without a noticeable delay, and the key lights up. Only the first press after opening Armonic may take a moment longer. |
| K3 | While I hold the key, the note rings and fades like a real piano. When I let go, it stops softly, without a click. |
| K4* | Pressing near the front edge of a key plays louder than pressing near the back, and uses a different recording, not just more volume. |
| K5* | While I hold a key, I see the name of its note, such as F♯4. |
| K6 | If I press a key, drag the mouse away and let go, the note stops and the key goes dark. |
| K7 | While the piano sounds are loading, I see that Armonic is getting ready. If loading fails, I see a message and can try again. |
| K8 | The piano works without contacting any website other than my own Armonic. |

"Without a noticeable delay" means under 50 ms between the press and the start of the sound, measured inside the browser. The first press may take up to half a second, because browsers keep a page silent until someone touches it, and waking up the sound takes a moment.

## The workflow

| | Criterion | How the owner sees it |
|---|---|---|
| F1 | Every PR runs the type checks, unit tests and end-to-end tests on a fresh GitHub machine, against the Docker image that would ship. | The list of checks on every PR |
| F2 | A PR with a failing check can't be merged. | A PR broken on purpose, with merging blocked |
| F3 | Each PR links to a page with a video with sound, recorded from its new tests, with a title card per criterion. A new push replaces it. | The keyboard PR's own video |
| F4 | The same page shows a tour video of the main features, at most one minute long. | The keyboard PR |
| F5 | The AI opens PRs under its own name. They can't be merged without my approval, and a new push cancels it. | A PR where each step is tried |
| F6 | A second AI session reviews each PR, summarises it in plain language, and blocks the merge if it finds something serious or doesn't finish. | A PR with a planted bug and a weakened test, both caught |
| F7 | At most ten minutes after a merge, the new version runs on my VPS without me doing anything. | The version shown in the app matches the merge |
| F8 | If a new version doesn't start properly, the previous one returns with its database and the app tells me. | A release broken on purpose, tried on the VPS before it holds real songs |
| F9 | I can open Armonic on my laptop and phone through Tailscale, and it doesn't answer on the VPS's public address. | Both devices, plus a request from outside |
| F10 | Installing a package version that is less than a week old fails, unless that exact version is listed as an exception with a reason. | A test in the checks |

F5 was true at first. On 30 December 2026, the owner decided that it's enough to read the second AI's report before merging. That's in [issue 27](https://github.com/freestingo/armonic/issues/27), and [the plan](../plan.md#how-a-change-gets-made) says how it works now.

## What the owner needs to do

1. Approve or change the criteria above.
2. Create the public GitHub repo, or tell the AI to do it.
3. Create the AI's GitHub App and install it on the repo. The AI provides the exact settings.
4. Run `claude setup-token` and save the result as a secret in the repo, for the reviewing AI.
5. Install Armonic on the VPS once, following [written steps](../install.md), which also turns on automatic updates.

Steps 1 to 4 come before the first PR, because nobody can approve a PR opened in their own name.

## Order of work

| PR | Contents | Criteria |
|---|---|---|
| [1](https://github.com/freestingo/armonic/pull/1) | An empty app with its checks, the merge rules, and instructions for future AI sessions | F1, F2, F5, F10 |
| [2](https://github.com/freestingo/armonic/pull/3) | The AI review, proven afterwards with [a planted bug](https://github.com/freestingo/armonic/pull/4) | F6 |
| [3](https://github.com/freestingo/armonic/pull/5) | The keyboard and the videos | K1 to K8, F3, F4 |
| [4](https://github.com/freestingo/armonic/pull/6) | Installation on the VPS, automatic updates and the way back | F7, F8, F9 |

PRs 1 and 2 build the workflow itself, so they come without videos. They are approved on the evidence in the table above.

## Not in this stage

- Uploading songs, the worker and the falling notes
- Playing chords by touch, which comes with the phone layout in stage 4
- Playing with the computer keyboard or a MIDI keyboard
