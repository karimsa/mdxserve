# Google Play listing and closed beta

The app runs on Android (`docs/designs/android.md`). This plan gets it onto Google Play: a
listing, a store build, and a closed test that testers can join. It mirrors what
`apps/app-store/` does for the App Store.

## Decisions (Karim, 2026-12-05)

| Question                     | Decision                                                                                                                                    |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Play Console account         | Exists. The app has not been created in it yet                                                                                              |
| How the store build is made  | EAS Build, as on iOS                                                                                                                        |
| How the listing reaches Play | Scripted now, with fastlane supply, mirroring the App Store sync                                                                            |
| Where the listing lives      | A new workspace, `apps/play-store/`                                                                                                         |
| Account type                 | Personal, created after 2023-11-13: the closed test needs 12 testers opted in for 14 days in a row before production                        |
| Category                     | `Productivity`, decided by Karim on 2026-12-05 (readers and editors of Markdown and notes sit there; terminal-style utilities sit in Tools) |
| Contact email                | The one the App Store listing uses (`hey@karim.build`)                                                                                      |

## What Google requires

Read from Google's and fastlane's pages on 2026-12-05.

| Item               | Rule                                                                                                                                      |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| App name           | 30 characters at most                                                                                                                     |
| Short description  | 80 characters at most                                                                                                                     |
| Full description   | 4,000 characters at most                                                                                                                  |
| Icon               | 512×512, 32-bit PNG, 1024 KB at most                                                                                                      |
| Feature graphic    | Required. 1024×500, JPEG or 24-bit PNG, no alpha                                                                                          |
| Phone screenshots  | 2 to 8. JPEG or 24-bit PNG, no alpha, each side 320 to 3,840 px, long side at most 2.3× short                                             |
| Promotion          | At least four screenshots of 1080×1920 or larger                                                                                          |
| Tablet screenshots | Optional                                                                                                                                  |
| Target API level   | Android 16 (API 36) or higher. Expo SDK 58 targets 36                                                                                     |
| Closed test        | A personal account created after 2023-11-13 gets production access only after a closed test with 12 testers opted in for 14 days in a row |
| API uploads        | Allowed only after one build has been uploaded by hand in Play Console                                                                    |

Sources:
[store listing](https://support.google.com/googleplay/android-developer/answer/9859152),
[preview assets](https://support.google.com/googleplay/android-developer/answer/9866151),
[testing requirements](https://support.google.com/googleplay/android-developer/answer/14151465),
[target API level](https://support.google.com/googleplay/android-developer/answer/11926878),
[fastlane supply](https://docs.fastlane.tools/actions/supply/).

## Who does what

Some steps need a person: Google's agreements, a signing key's first creation, and the first
upload.

```mermaid
flowchart TD
  A[Karim: create the app in Play Console] --> C
  B[Agent: listing, images, privacy page, EAS config] --> C[Karim asks for the build: eas build, Android]
  C --> D[Karim: upload the first .aab by hand to the closed test]
  D --> E[Karim: fill Play Console's forms from console.md]
  E --> F[Karim: add testers, send for review]
  D --> G[Karim: create the service account key]
  G --> H[yarn play-store upload: copy and images]
  G --> I[eas submit: later builds]
```

## Requirements

Users: the **shopper** (someone looking at the listing on Google Play), the **tester** (someone
in the closed test), the **maintainer** (Karim), the **agent** (an agent working in this
repository), and the **Play reviewer** (Google's review).

### User requirements

#### The listing

| ID  | Requirement                                                                                                      |
| --- | ---------------------------------------------------------------------------------------------------------------- |
| U1  | The shopper shall be able to read what the app does in the short description, in 80 characters or fewer.         |
| U2  | The shopper shall be able to read the full description without meeting the words iPhone, iPad, iOS or App Store. |
| U3  | The shopper shall be able to see four phone screenshots: the reader, the comments, a diagram and a data table.   |
| U4  | The shopper shall be able to see in each screenshot the app as it runs on Android, with Android's status bar.    |
| U5  | The shopper shall be able to open a privacy policy that names the Android app and what it stores on the phone.   |
| U6  | The shopper shall be able to reach a support page that names Android's settings where it names iOS's.            |

#### The closed test

| ID  | Requirement                                                                                                       |
| --- | ----------------------------------------------------------------------------------------------------------------- |
| U7  | The tester shall be able to install the app from Google Play after joining the closed test by its link.           |
| U8  | The tester shall be able to open the sample server's example plan with no server of their own.                    |
| U9  | The Play reviewer shall be able to use every screen of the app with no account and no server, from written steps. |

#### Maintaining it

| ID  | Requirement                                                                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------- |
| U10 | The maintainer shall be able to change any word of the listing by editing one file, `apps/play-store/listing.md`.   |
| U11 | The maintainer shall be able to remake every listing image with two commands, a capture and an export.              |
| U12 | The maintainer shall be able to send the copy and images to Google Play with one command, `yarn play-store upload`. |
| U13 | The maintainer shall be able to see what an upload will change before it is sent, and decline it.                   |
| U14 | The maintainer shall be able to answer each Play Console form from one file that gives the answer and its reason.   |
| U15 | The maintainer shall be able to make the store build with `eas build --platform android --profile production`.      |
| U16 | The agent shall be able to learn how the listing is built, captured and uploaded from `AGENTS.md`.                  |

### System requirements

#### Copy

| ID  | Requirement                                                                                                                                                                                                   |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S1  | `apps/play-store/listing.md` shall hold the app name, short description, full description, each screenshot's headline and subtitle, the feature graphic's line, the URLs, the category and the contact email. |
| S2  | `yarn play-store test` shall fail when the app name exceeds 30 characters.                                                                                                                                    |
| S3  | `yarn play-store test` shall fail when the short description exceeds 80 characters.                                                                                                                           |
| S4  | `yarn play-store test` shall fail when the full description exceeds 4,000 characters.                                                                                                                         |
| S5  | `yarn play-store test` shall fail when any listing text contains iPhone, iPad, iOS or App Store.                                                                                                              |
| S6  | `yarn play-store test` shall fail when a shot has no copy row or a copy row has no shot.                                                                                                                      |
| S7  | Prettier shall leave `listing.md` unchanged, so its values reach Google Play byte for byte.                                                                                                                   |

#### Images

| ID  | Requirement                                                                                                                                                                            |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S8  | `yarn play-store capture` shall build a release build of the app and install it on one Android emulator.                                                                               |
| S9  | The capture shall show the dark appearance, a clock of 9:41 and full signal and battery, as the App Store set does.                                                                    |
| S10 | The capture shall write `captures/<shot>.png` for reader, comments, diagram and data, from Maestro flows.                                                                              |
| S11 | `yarn play-store export` shall write each phone screenshot to `screenshots/<shot>.png` at 1080×1920 or larger, with a long side at most 2.3 times the short side and no alpha channel. |
| S12 | `yarn play-store export` shall write the feature graphic to `screenshots/feature-graphic.png` at exactly 1024×500 with no alpha channel.                                               |
| S13 | `yarn play-store export` shall write the icon to `screenshots/icon.png` at exactly 512×512, from the app's own icon artwork.                                                           |
| S14 | The export shall draw the phone around each capture itself, using no third party's device artwork.                                                                                     |
| S15 | The export shall write a shot whose capture is missing to the gitignored `out/`, never to `screenshots/`.                                                                              |
| S16 | `yarn play-store test` shall fail when a committed image has the wrong size or an alpha channel it may not have.                                                                       |

#### Upload

| ID  | Requirement                                                                                                                                            |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| S17 | `yarn play-store metadata` shall write fastlane supply's folders from `listing.md` and `screenshots/`, with no network access.                         |
| S18 | `yarn play-store upload` shall send the listing text, the icon, the feature graphic and the phone screenshots, and nothing else.                       |
| S19 | `yarn play-store upload` shall never upload a build, create or change a release, change a track, or write a changelog.                                 |
| S20 | A local `yarn play-store upload` shall first validate with Google Play, print what it will send, and send only after the maintainer confirms.          |
| S21 | `yarn play-store upload` shall read the service account key from `~/.googleplay/service-account.json` or the path in `GOOGLE_PLAY_KEY_PATH`.           |
| S22 | `yarn play-store upload` shall exit 0 with a notice, sending nothing, when Google Play reports that the app does not exist yet.                        |
| S23 | The `Play Store sync` workflow shall run the upload on each push to `main` that changes the listing, the images or the scripts it runs, and on demand. |
| S24 | The `Play Store sync` workflow shall skip with a notice when its secret is absent.                                                                     |

#### Build and submit

| ID  | Requirement                                                                                                                           |
| --- | ------------------------------------------------------------------------------------------------------------------------------------- |
| S25 | The `production` EAS profile shall produce an Android App Bundle of the release variant.                                              |
| S26 | The store build shall declare only the permissions the release build declares today: camera, internet, network state and Wi-Fi state. |
| S27 | `eas.json` shall hold an Android `submit` entry that sends a build to the closed test as a draft release.                             |

#### Website

| ID  | Requirement                                                                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------- |
| S28 | `/privacy` shall say what the Android app stores on the phone and where (the paired servers and their credentials). |
| S29 | `/privacy` shall say which permissions the Android app asks for and when (the camera, when the scanner opens).      |
| S30 | `/support` shall name Android's setting for local network access beside iOS's.                                      |
| S31 | The website shall show no Google Play link or badge until the app is public on Google Play.                         |

### Constraints

| ID  | Constraint                                                                                                              |
| --- | ----------------------------------------------------------------------------------------------------------------------- |
| C1  | The App Store listing, its images and its sync workflow shall produce byte-identical output before and after this work. |
| C2  | Code both store workspaces need shall exist once. The Play workspace imports it; it keeps no copy.                      |
| C3  | No key, keystore or service account file shall be committed. The repository is public.                                  |
| C4  | No agent shall run `eas build`, `eas submit` or `yarn play-store upload` unasked.                                       |
| C5  | The capture shall run locally only, never in CI. It needs the Android SDK, an emulator and Maestro.                     |
| C6  | The package name `co.alibhai.mdxserve` shall not change: Google Play fixes it at the first upload.                      |
| C7  | Every image shall come from the real app or the app's own artwork, never from a drawn screen.                           |

## Design

### Workspace

```text
apps/play-store/
├── listing.md            # the only copy of the listing's text
├── console.md            # answers for Play Console's forms, each with its reason
├── maestro/              # Android flows; shared steps come from apps/app-store/maestro
├── screenshots/          # committed: what goes to Google Play
├── scripts/
│   ├── capture.ts        # Gradle release build, emulator, demo-mode status bar, Maestro
│   ├── export.ts         # Storybook to exact-size PNGs
│   ├── metadata.ts       # supply's folders
│   └── upload.ts         # validate, confirm, supply
├── src/
│   ├── listing.ts        # Play's fields, read with the shared parser
│   ├── shots.ts          # the Android phone, four shots, the feature graphic
│   ├── supply.ts         # supply's arguments
│   └── Shots.stories.tsx
└── tests/
```

`captures/`, `out/`, `fastlane-metadata/` and `storybook-static/` are generated and gitignored.

### Sharing with `apps/app-store`

`apps/app-store` mixes generic code with Apple's devices. The generic parts move behind named
exports of `@mdxserve/app-store`, and `apps/play-store` depends on it with `workspace:*`:

| Shared                                                       | Stays Apple's                                |
| ------------------------------------------------------------ | -------------------------------------------- |
| The `listing.md` section, list and table parsers             | The field set, deliver's file layout, limits |
| `StoreFrame` and the drawn phone, `frameGeometry`            | The devices, bezels, shot ids                |
| The Storybook export loop (serve, open, screenshot, flatten) | The story list                               |
| `store.css`                                                  | `deliver.ts`, the App Store Connect check    |

The implementer may instead move the shared code to a small private package if exports from
`apps/app-store` fight knip or the lint rules. C1 and C2 hold either way.

### Images

- One emulator, a Pixel-class phone at 1080×2424. The capture uses Android's demo mode
  (`adb shell am broadcast -a com.android.systemui.demo`) for the clock, signal and battery.
- The four phone shots reuse the App Store set's layout: headline, subtitle, the phone running
  off the bottom of a 1320×2868 canvas (ratio 2.17, inside Google's 2.3).
- The phone is drawn in CSS (`StoreFrame`'s `DrawnPhone`), so no bezel file is needed and
  nothing is licensed from Google or a phone maker (S14).
- The feature graphic is a Storybook story: the lockup and one line from `listing.md` on the
  app's page colour.
- Tablet screenshots are left out. Android tablets are untried (`AGENTS.md`).

### Build, first upload and later uploads

- EAS Build makes an `.aab` for Android when `distribution` is `store`, so the `production`
  profile needs no new field. The first build asks EAS to create the upload keystore; a person
  answers that prompt.
- Karim uploads the first `.aab` by hand to the closed testing track. That fixes the package
  name and turns on the API.
- Later builds go up with `eas submit --platform android`, as iOS builds do. `eas.json` gets
  `submit.production.android` with the `internal` testing track (to be confirmed by Karim; closed
  testing is `alpha`) and `releaseStatus: "draft"`, and reads the same service account key.
- The listing goes up with fastlane supply, with every binary, track and changelog option
  turned off (S18, S19). fastlane is pinned in a `Gemfile`, as in `apps/app-store`.

### Play Console forms

`console.md` gives the answer and the reason for each form, so filling them in is copying:

| Form                          | Answer in short                                                                    |
| ----------------------------- | ---------------------------------------------------------------------------------- |
| App access                    | All functionality is available without an account; steps to open the sample server |
| Ads                           | No ads                                                                             |
| Content rating                | No violence, sexual content, gambling or user-to-user communication                |
| Target audience               | 18 and over (a developer tool)                                                     |
| Data safety                   | Collects and shares no data; pairing credentials stay on the phone                 |
| Government, financial, health | None                                                                               |
| Category                      | Productivity (decided by Karim, 2026-12-05)                                        |

## PR split (proposed, not opened)

| PR  | Title                                                                           | Holds                                                                          |
| --- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 1   | `feat(site): Cover the Android app in the privacy policy and support page`      | S28 to S31                                                                     |
| 2   | `chore: Add the Google Play listing, its screenshots and feature graphic`       | The workspace, copy, capture, export, images, `console.md`, the shared exports |
| 3   | `ci: Sync the Google Play listing and submit Android builds to the closed test` | `metadata`, `upload`, the workflow, `eas.json`, `AGENTS.md`                    |

PR 1 is independent. PR 3 builds on PR 2.

## Tasks

- [ ] **T1. Website.** `/privacy` and `/support` cover Android (S28 to S31). Re-run
      `yarn site capture` only if a shot changes. Done when: U5, U6.
- [x] **T2. Shared code.** Split the generic parts of `apps/app-store` from Apple's and export
      them. Done when: C1 (its tests pass unchanged and `yarn app-store metadata` writes the
      same files), C2.
- [x] **T3. Copy.** `apps/play-store/listing.md`, `src/listing.ts`, the limit tests. Draft the
      copy from the App Store listing. Done when: S1 to S7. Karim approves the words.
- [x] **T4. Capture.** `scripts/capture.ts` and the Android Maestro flows. Done when: S8 to
      S10, with the four captures looked at.
- [x] **T5. Export.** The shot set, the feature graphic and icon stories, `scripts/export.ts`,
      the committed images. Done when: S11 to S16, U3, U4.
- [x] **T6. Console answers.** `apps/play-store/console.md`. Done when: U9, U14.
- [x] **T7. Upload.** `metadata`, `upload`, `supply.ts`, the `Gemfile`, their tests. Done
      when: S17 to S22, checked against Google Play with `validate_only` once the app exists.
- [x] **T8. Workflow and submit.** `play-store-sync.yml`, `eas.json`'s Android submit entry.
      Done when: S23 to S27.
- [x] **T9. Docs.** `AGENTS.md`: a "Play Store listing" section, the workspace table, and the
      app's row no longer saying iOS only. Done when: U16.

### For Karim

In order. Each box is a step only you can take.

- [ ] Decide the testing track. `eas.json` submits to `internal` (up to 100 testers, none of
      Google's 12-tester rule) and `yarn play-store upload` reads the release on the same
      track (`TRACK` in `apps/play-store/src/supply.ts`). With three testers, `internal` fits.
      To move to closed testing later, change `track` in `apps/mobile/eas.json` to `alpha` and
      `TRACK` to match: a test fails until both agree. The 12 testers for 14 days still have to
      be on a closed test before production access, so line them up before starting that clock.
- [ ] Create the app in Play Console: name `mdxserve`, app, free.
- [ ] Say when to run the first `eas build --platform android --profile production`, and
      answer its keystore prompt.
- [ ] Upload that `.aab` by hand to the track you chose (Testing, then Internal testing, create a
      release). Exactly one release on that track: supply refuses a track with none or several.
- [ ] Fill in Play Console's forms from `console.md`.
- [ ] Create the service account: Google Cloud console, the project linked to Play Console (or a
      new one), IAM and admin, Service accounts, create one, then Keys, add key, JSON. Enable
      the Google Play Android Developer API on that project.
- [ ] Invite the service account's email in Play Console, Users and permissions, with access to
      this app and the permissions "Edit store listing, pricing and distribution" (what the
      listing upload needs) and "Release to testing tracks" (what `eas submit` needs to put a
      draft on the track). It can take a while to start working after the invitation.
- [ ] Save the key at `~/.googleplay/service-account.json`.
- [ ] Add the key's contents as the `GOOGLE_PLAY_SERVICE_ACCOUNT_KEY` secret in a GitHub
      environment named `play-store`.
- [ ] Run `yarn play-store upload`. It validates with Google Play, shows what it will send and
      asks. It was not run against Google Play while it was written (no key, no app): if it fails,
      supply's message is printed as it came.
- [ ] Later builds: `eas build --platform android --profile production`, then
      `eas submit --platform android --profile production` (a draft release on the track).
- [ ] Add the testers (an email list or a Google Group) and send the test for review. The account
      is personal and newer than 2023-11-13, so production access needs 12 testers opted in for
      14 days in a row on a closed test.

## Changelog

- 2026-12-05: Plan written from Karim's four decisions, Google's current rules and a map of
  `apps/app-store`.
- 2026-12-05: T2 done. The shared code stays in `@mdxserve/app-store` behind named `exports`
  (`listing-parser`, `frame-geometry`, `frame`, `export-frames`, `store.css`); no separate
  package was needed. `yarn app-store test` passes unchanged and `yarn app-store metadata`
  writes byte-identical files.
- 2026-12-05: Karim answered the open questions (see Decisions): personal account, so the
  12-tester, 14-day closed test applies; category `Productivity` for now; the contact email is
  the App Store listing's. PR split approved as written.
- 2026-12-05: T3 done. `apps/play-store/` holds `listing.md`, `src/listing.ts` and the limit
  tests; it reads the listing with the parser `@mdxserve/app-store` exports.
- 2026-12-05: T4 done. `yarn play-store capture` builds the release APK with Gradle (or reuses
  it), picks one emulator (`--serial`, the only running one, or the AVD `mdxserve`), refuses
  anything that is not an emulator, sets the dark appearance and Android's demo mode (9:41, full
  Wi-Fi, full battery, no notifications; the mobile signal is hidden because the emulator's own
  radio shows a "3G" that demo mode cannot change), and runs `maestro/phone.yaml`. The shared
  `Frame` gained an optional `drawn` style (corner radii, padding, a punch-hole camera) with
  defaults that leave the App Store images byte-identical (re-checked with its captures and
  bezels).
- 2026-12-05: T5 done. `yarn play-store export` writes the four phone shots, the feature
  graphic (the launch image's lockup, `apps/mobile/assets/opening-dark.png`, and the listing's
  line) and the icon (`apps/mobile/assets/icon.png`, the full-bleed square the app icon is
  rendered as) to `screenshots/`.
- 2026-12-05: Karim decided the category: `Productivity`. T6 done: `apps/play-store/console.md`
  gives each Play Console form's answer and reason, checked against the code.
- 2026-12-05: Capture snoozes every active notification for an hour after entering demo mode and
  unsnoozes them on exit: demo mode does not hide Android 17's Safety Center "no screen lock"
  icon. Screenshots recaptured without it.
- 2026-12-05: T7 done. `yarn play-store metadata` writes supply's folder
  (`fastlane-metadata/android/en-US/`: three texts, icon, feature graphic, four numbered phone
  screenshots) and `yarn play-store upload` runs `fastlane supply` with the binary, changelog,
  track and release options off or absent (`src/supply.ts`, with its tests). A listing-only
  supply run still looks up a release on a track (supply's `perform_upload_meta`), so it names
  the `internal` track, which a test keeps equal to `eas.json`'s. The app-not-created case is
  `Package not found: co.alibhai.mdxserve` in supply's output. Not run against Google Play: no
  key, no app.
- 2026-12-05: T8 done. `.github/workflows/play-store-sync.yml` mirrors the App Store's, with the
  `play-store` environment and the `GOOGLE_PLAY_SERVICE_ACCOUNT_KEY` secret. `eas.json`'s
  `production` build has `android.buildType: app-bundle` (the default for a store build, made
  explicit) and `submit.production.android` sends to `internal` as a `draft`, reading the key at
  `$HOME/.googleplay/service-account.json` (outside the repository); both parse with the
  installed eas-cli's `eas-json`.
- 2026-12-05: T9 done. `AGENTS.md` has a "Play Store listing" section; the workspace table, the
  app's row and "Working on the app" no longer say iOS only or that Android has no EAS profile.
