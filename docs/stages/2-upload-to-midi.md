# Stage 2: add a song and get its piano as MIDI

Status: **approved by the owner on 25 December 2026. Every criterion is met since 27 December 2026. Only the owner's decision about the results is still open: are they good enough on real songs?**

At the end of this stage, the owner can add a song from any device. Their laptop takes it apart, and they download the backing track, the isolated piano and the MIDI file. The falling notes follow in stage 3.

Each line becomes one end-to-end test and one title card in the video. For L1 to L3, the tests install the worker on a throwaway laptop. Only the real one could show that it also works with Docker Desktop on Windows. It does: the worker went on with a song after a restart of Docker Desktop (in a trial on 26 December 2026) and after the laptop had slept (with the real Armonic on 27 December 2026). Lines marked with * go beyond [the plan](../plan.md). The owner approved them all in [issue 8](https://github.com/freestingo/armonic/issues/8) and asked for S4, whose second sentence is the AI's suggestion. S5 came later that day, with their approval.

## Adding a song

| | Criterion |
|---|---|
| U1 | When I choose an audio file and say whether it's a mix or solo piano, it's uploaded and appears in the list of songs. |
| U2 | I can add MP3, M4A, FLAC, WAV and OGG files. Anything else is refused, and I see why. |
| U3 | While a song uploads, I see how far it is. If the connection breaks, I see that and can try again, and no half song ends up in the list. |
| U4* | A song can be up to 30 minutes long. A longer file is refused, because it would keep the laptop busy for more than three hours. |
| U5 | The list shows each song's title, who added it and when. |
| U6* | I can delete a song with all its files, after confirming it. |

## While the laptop works

| | Criterion |
|---|---|
| P1 | For each song, I see what's happening: waiting, isolating the piano, writing down the notes, done or failed. The list changes by itself. |
| P2* | While a song is being processed, I see roughly how much longer it takes. |
| P3 | If my laptop is asleep, off or offline, the app says that it's waiting for the laptop. When the laptop is back, the work goes on by itself. |
| P4 | If the laptop restarts in the middle of a song, only the step it was working on starts over. |
| P5 | If a song fails, I see the reason in plain words and can try again. |
| P6 | Several songs are processed one after the other, in the order they were added. |
| P7 | If Armonic on the VPS and on the laptop have versions that don't fit together, songs wait, and the app says why. |

## The result

| | Criterion |
|---|---|
| R1 | When a mix is done, I can download the backing track, the isolated piano and the MIDI file. For solo piano, I can download the MIDI file. The files are named after the song. |
| R2 | The backing track and the isolated piano add up to exactly the original. |
| R3 | The MIDI file has the right notes at the right time, how hard each one was struck, and the pedal. This is measured with songs made for the purpose, whose notes are known. The pass mark comes from the first measurements, and the owner approves it. |
| R4* | I can listen to the original, the backing track and the isolated piano right in the app, one at a time, to hear whether the separation worked. |

## The laptop

| | Criterion |
|---|---|
| L1 | Once I've installed the worker by following written steps, it starts by itself together with Docker Desktop. |
| L2 | The worker updates itself after a merge, but never in the middle of a song. |
| L3* | I can keep using my laptop while it works on a song, because the worker leaves one of the four processor cores free. |
| L4 | Only my laptop can fetch songs to work on and hand in results. That takes a secret key, which only the laptop and the VPS have. |

## Keeping songs safe

| | Criterion |
|---|---|
| S1 | Every night, the database is copied to the folder with the audio files. The copies of the last 14 days are kept. |
| S2* | If the folder with the audio files can't be reached, the app says so and accepts no new songs. Otherwise they could end up in the wrong place. |
| S3* | If Armonic updates itself while the laptop is working on a song, the work goes on afterwards. |
| S4 | I choose in the app in which folder the audio files are kept, such as `armonic/stems` on a network drive. If I choose another folder later, new songs go there, and the songs I already have stay where they are. |
| S5* | If Armonic is restarting when I open one of its pages, such as during an update, I see a clear message and can try again. |

## The checks

| | Criterion |
|---|---|
| C1 | Every PR sends a 10-second clip through the real models on GitHub, from the upload to the finished files. If too many notes are wrong, the PR can't be merged. |

### The pass mark

For R3 and C1, the real models get ten seconds of music that were written for this. They have 62 notes: soft and loud, slow and fast, with and without the pedal. One version is a mix with drums, bass and strings, and the other is solo piano. This is what the first measurements on GitHub showed, and what every PR has to reach. The owner approves these numbers by merging the PR that adds them.

| | Mix | Solo piano | Pass mark |
|---|---|---|---|
| Notes that were found | 62 of 62 | 62 of 62 | at least 95% |
| Notes that nobody played | 0 | 1 | at most 5% |
| How early or late they start, on average | 4.0 ms | 3.5 ms | at most 10 ms |
| How much too long or too short they are, on average | 0.11 s | 0.10 s | at most 0.2 s |
| How well loud and soft notes are told apart, from 0 to 1 | 0.92 | 0.93 | at least 0.85 |
| How often it's right whether the pedal is down | 87% | 88% | at least 80% |

A note counts as found if it's the right key and starts at most 50 ms early or late.

This music is cleaner than a real recording. It shows whether the models have got worse, but not how good they are on a dense song. The owner's ears decide about that at the end of this stage.

### Notes

In U3, a connection also counts as broken if it stands still for a minute. U6 was planned for stage 4, but until then every mistake and every test would have stayed in the list. S5 is about pages that are opened from within Armonic. If Armonic isn't open yet, the browser shows its own message, because nobody else can answer.

## What the owner needs to do

1. Install the worker on the laptop once, following [written steps](../install-laptop.md).
2. Keep a private copy of the RoFormer model (700 MB). Nobody knows how long it will stay online.
3. At the end, listen to a few real songs and decide whether the result is good enough. That also settles whether an electric piano ends up in the piano track, which [the plan](../plan.md#not-proven-yet) still lists as an open question.

## Order of work

| PR | Contents | Criteria |
|---|---|---|
| 1 | Adding, listing and deleting songs, the folder for the audio files, the database and its nightly copy | U1 to U6, S1, S2, S4 |
| 2 | Processing songs, with a stand-in for the laptop | P1 to P7, R1, R4, L4, S3, S5 |
| 3 | The real models | R2, R3, C1 |
| 4 | The worker on the laptop | L1 to L3, and P3 with the real laptop |

## Not in this stage

- The falling notes, playing the original and the MIDI together, changing the speed and looping (stage 3)
- Renaming songs and the phone layout (stage 4). Uploading and downloading already work on a phone, but the page isn't made for it yet.
