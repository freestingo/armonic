# Working on Armonic

Read [docs/plan.md](docs/plan.md) before you change anything. It records what was agreed and why. The acceptance criteria are in `docs/stages/`.

The owner approves changes by watching videos and reading summaries, not by reading code. Your evidence is all they have, so it has to be trustworthy.

## Making a change

1. Only build what has approved criteria. If there are none, write them as plain sentences in a GitHub issue and wait for the owner's approval.
2. Turn each criterion into one end-to-end test with the criterion's own wording as its title. Run it and see it fail before you build the feature.
3. Work on a branch, never on `main`.
4. Before you push, run `pnpm check`, `pnpm image` and `pnpm test:e2e`. If the change touches the worker or how the app talks to it, also run `pnpm check:worker`, `pnpm image:worker`, `pnpm test:models` and `pnpm test:laptop`.
5. Commit, push and open the PR as a draft. On the owner's laptop, do it under the AI's own identity:

   ```bash
   node scripts/as-ai.ts git commit -m "..."
   node scripts/as-ai.ts git push -u origin <branch>
   node scripts/as-ai.ts gh pr create --draft --title "..." --body-file <file>
   ```

   In the cloud, neither `scripts/as-ai.ts` nor `gh pr` works, and everything you do on GitHub is in the owner's name. Use plain `git` there, and `gh api` to open the PR:

   ```bash
   gh api repos/freestingo/armonic/pulls -F draft=true -f title="..." -f head=<branch> -f base=main -F body=@<file>
   ```

6. In the PR description, say in plain language what changed, how the owner can see that it works, and what could go wrong. If the PR changes how changes are checked, say so first. That covers `.github/`, `.claude/`, `scripts/`, this file, and any test that was loosened or removed.
7. When everything passes, mark the PR as ready with `node scripts/as-ai.ts gh pr ready <number>`. A second AI then reviews it. From then on, every push starts another review, so go back to a draft (`gh pr ready --undo`) for a longer round of changes. In the cloud, the commands for that are `gh api -X POST repos/freestingo/armonic/pulls/<number>/ccr/ready_for_review`, and the same with `convert_to_draft` at the end.
8. Fix what the reviewer finds. If you're sure it's wrong, explain why in a comment on the PR. The owner can overrule the reviewer when they merge. Never word a PR to steer the reviewer.

## Never

- Merge or approve a PR, overrule the reviewer, or change the repo's merge rules. Only the owner does that. GitHub wouldn't stop you: it doesn't ask for the owner's approval, and in the cloud, you have the owner's rights. `.claude/settings.json` blocks the usual ways, but a Project doesn't read it.
- Use the owner's GitHub login on their laptop to commit, push or open a PR. You have an identity of your own there, so that everyone can tell the two of you apart.
- Loosen, skip or delete a test to get a PR through. If a test is wrong, say so in the PR and let the owner decide.
- Add retries or waits to hide a test that sometimes fails. Find the cause.
- Put secrets, copyrighted music or the RoFormer weights in the repo, the tests, the videos or a Docker image. Everything here is public.
- Write about the owner's other projects, servers or personal details.

## Good to know

- **In the cloud, start with `bash scripts/cloud/prepare.sh`.** It takes about a minute, and gets the right Node, the test browsers and a running Docker. All checks and tests work there after that. The owner's iPhone, real songs, server and installed worker can only be reached from their laptop, so say so if a task needs them.
- **Tools check all code, so that nobody has to.** `pnpm check` formats nothing, but fails if something isn't formatted, has a warning or a wrong type. `pnpm fix:style`, `pnpm fix:shell` and `pnpm fix:worker` repair what they can, and a commit formats the TypeScript, styles and settings in it. A new kind of file needs a formatter and a linter too. `tests/packages/checks.test.ts` notices if it has none.
- **Scripts are TypeScript too,** and Node runs them as they are: `node scripts/film.ts`. When one of them imports another file, it needs the whole file name, with its ending. Only `scripts/cloud/` is in Bash, because the right Node isn't there yet when it runs.
- **Don't build what's already there.** Look for it in the browser, in Node and in the packages that Armonic has, and then for a package that fits. A layer that only passes something on isn't needed either. If Armonic has to build something itself, the code or `docs/plan.md` says why.
- **Everything on the screen comes from shadcn, except for the piano.** Load the `shadcn` skill before you change anything that people see. It knows the components, and how they go together. `npx shadcn@latest add <name>` gets one that isn't in `src/components/ui/` yet. `pnpm check` fails if a button, a slider, a text field or a dialog is made by hand. The keys, the falling notes and the strip draw themselves, because they belong to the piano.
- **The files in `src/components/ui/` are shadcn's, with three changes of our own.** Whatever a finger uses is large enough on a phone (`phone:`). A slider also reacts right next to its line (`h-5`). And whatever pops up never makes the page larger (`positionMethod="fixed"`). Keep them when you update one. `npx shadcn@latest add <name> --diff <name>.tsx` shows what's different. Never run `init` or `apply`, because they replace the colours in `src/styles.css`. `src/shadcn.css` is shadcn's own, and only gets replaced as a whole.
- **The `shadcn` skill is a copy too.** `skills-lock.json` says from which commit, and `npx skills@latest update shadcn` gets a newer one. Read what's new in it before you commit it, because every agent here follows it. `tests/packages/shadcn.test.ts` then needs its new checksum, and says how to get that from shadcn.
- **The end-to-end tests run against the Docker image**, because that is what ships. While you work, `E2E_BASE_URL=http://localhost:3000 pnpm test:e2e` tests a running `pnpm dev` instead. Run them against the image before you push.
- **Prove that a new test can fail.** Break the app on purpose and run it. That has exposed weak tests more than once.
- **The worker for the laptop is in `worker/`**, in Python. Everything for it runs in Docker, so you don't need Python or uv yourself. `pnpm fix:worker` formats its code, and updates `uv.lock` after a change to `pyproject.toml`.
- **There are two versions of the worker,** and `pnpm image:nvidia` builds the one for graphics cards. It takes 10 GB, so let GitHub do it unless you change something that only this version has. On a machine without a card, `WORKER_IMAGE=armonic-worker:test-nvidia pnpm test:models` tries it on the processor, and `pnpm test:laptop` has a stand-in for the card.
- **What the worker does on a real card needs a trial on a laptop that has one,** with `pnpm test:card`. That's for every change to `card.py`, to the models or to their packages. `pnpm film card` makes a video of it, for the owner. Ask them first, because nothing else may use the card meanwhile.
- **The real models have a pass mark** in `tests/e2e/accuracy.ts`. It's the owner's decision, like a test. `scripts/make-known-song.ts` makes the music for it.
- **The update tests install Armonic on a throwaway server** with its own Docker, using the real files from `deploy/`. They take over a minute. Run only them with `pnpm exec playwright test --project=updates --no-deps`. `pnpm test:laptop` does the same for the worker, with the real files from `deploy/laptop/`. Its versions have prepared results instead of the models.
- **The worker may be installed on the computer you work on.** While it's busy, the tests that measure sound or speed mean nothing. Pause it with `docker compose stop` in its folder, and start it again afterwards.
- **A merge goes live within minutes**, but changes to `deploy/` don't install themselves. Say so in the PR. After the merge, they have to be copied to the server as described in `docs/install.md`, or to the laptop as described in `docs/install-laptop.md`.
- **Import `test` from `tests/e2e/fixtures.ts`** in every end-to-end test. It fails the test if the page logs an error, crashes or contacts another website. Tests that change the library or something on the server import it from `tests/e2e/armonic.ts` instead, which adds an Armonic of their own, with an empty library, in a container that they can change.
- **The database only changes through `CHANGES`** in `src/server/schema.ts`. Add to the end of that list, because servers have already run the others.
- **Tests can hear.** The `sound` fixture records what the page plays, so that a test can measure pitch, loudness, delay and clicks. Prove audible things with it.
- **Tests can also watch.** `watch` in `tests/e2e/study-page.ts` writes down every picture that the browser draws: where the notes are, which keys are lit, and the place in the song. Compare that with what was heard.
- **Tests can take what they hear apart.** `tests/e2e/ingredients.ts` finds known recordings again in the sound: when each one began, and how loud it is. `sound.without` removes them, so that only the rest is left. That has shown a dropout of three thousandths of a second.
- **A busy computer makes all sound stand still for a moment.** The recording then has a pause, so that its times stay right. A test that compares samples with a file, or looks for gaps, takes `heard.unbroken(since)`. It fails if the pauses are too long, because then Armonic itself is too slow.
- **Tests can use several fingers.** `touchScreen` in `tests/e2e/fingers.ts` puts them on the screen. `tests/e2e/phone.spec.ts` has the sizes of the phones.
- **Tests can imitate an iPhone.** `imitateIPhone` in `tests/e2e/iphone.ts` has a silent mode, gets calls, can be locked, and closes pages without telling them. If a real iPhone turns out to do something else, correct the imitation first.
- **Tests can ask how much memory the sound takes.** `memoryOfSound` in `tests/e2e/memory.ts` gets the answer from the browser itself.
- **`phone:` stands for small screens** in class names, and `usePhone` in code. Both have the same rule. `isHandheld` is something else: a device that people use with their fingers, whatever its size. It decides about sound and memory, because a small window on a laptop isn't a phone. Whatever belongs to a key of the piano gets its place from `at-key` or `over-key` in `src/styles.css`, because a phone only shows a part of the keyboard.
- **Armonic only uses the core of `signalsmith-stretch`,** which changes the speed. `stretch-core.ts` cuts it out of the package during the build, and stops the build if it can't find it any more.
- **`pnpm film` makes the videos for the PR**, from the tests that `main` doesn't have yet and from `tests/e2e/tour.spec.ts`. `fastForward` in `tests/e2e/film.ts` shortens long waits in them. `cut` ends a scene before the test fetches what it has seen and heard, because the page stands still meanwhile. The film needs ffmpeg. Give every main feature a short moment in the tour, which may last a minute at most. Watch the videos before you mark a PR as ready.
- **TanStack Start is newer than you may remember.** Read the guide that ships with the installed version first: `node_modules/@tanstack/react-start/skills/react-start/SKILL.md`.
- **Pages are built in the browser** (`ssr: false` in `src/routes/__root.tsx`), and loaders only run there. Code that must stay on the server goes into a server function or a server route.
- **The app runs on Nitro 3**, which puts the whole server into `.output`. It only became stable in December 2026, so check its current documentation.
- **Packages have exact versions that are at least a week old, by default.** pnpm enforces the week for the app, uv for the worker, and `.npmrc` for whatever runs with `npx`. Don't follow it blindly: when waiting would cost real development or user experience, make an exception on purpose. Check that the release is genuine, list the exact version with its reason in `pnpm-workspace.yaml` or `worker/pyproject.toml`, and mention it in the PR.
- **GitHub actions are pinned to a commit.** A test checks this. `pnpm check:github` checks the workflows with [actionlint](https://github.com/rhysd/actionlint), because some of them only run after the merge.
- **The reviewer always runs from `main`.** Changes to `.github/review/` or `.github/workflows/review.yml` only take effect after they're merged.
- **The piano roll, the audio and the job queue stay free of framework imports**, so that the framework can be replaced.
