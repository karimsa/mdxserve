# Play Console answers

What to enter in each Play Console form for mdxserve, with a line of why. Every claim about the
app was checked in the code (the file is named). Play Console changes its wording now and then:
where a question is described rather than quoted, check the wording in Play Console before you
answer.

Contact details and the listing's copy are in `listing.md`: it is the only copy of them.

## App details

| Field              | Answer                                                                                                |
| ------------------ | ----------------------------------------------------------------------------------------------------- |
| App name           | `mdxserve`                                                                                            |
| App or game        | App                                                                                                   |
| Free or paid       | Free. The app has no purchases (no billing library in `apps/mobile/package.json`).                    |
| Package name       | `co.alibhai.mdxserve`: fixed by the first upload, never change it                                     |
| Category           | `Productivity`. Decided by the maintainer on 2026-12-05. (Play Console may call the type "App".)      |
| Tags               | Pick what Play Console offers for document readers and developer tools; they are not in `listing.md`  |
| Contact email      | `hey@karim.build` (public; it is the App Store listing's, and `listing.md`'s `Email`)                 |
| Website            | `https://mdxserve.karim.build`                                                                        |
| Phone              | Optional: leave it empty                                                                              |
| Privacy policy URL | `https://mdxserve.karim.build/privacy` (it names the Android app, what it stores and its permissions) |

## App access

Answer: **All functionality is available without special access** (no login, no restrictions).

Why: the app has no account. A reviewer needs no server of their own either, because the app
ships a sample server of example documents that run on the phone and reach no network
(`apps/mobile/src/sample-server/`, its address `sample.mdxserve.invalid` never resolves).

If Play Console asks for instructions anyway, paste:

> mdxserve has no accounts and needs no server. To use every screen, add the sample server that
> comes with the app:
>
> 1. Open the app. On the first screen ("Set up in three steps"), tap "Try the sample server"
>    under the setup steps. This opens "Add a server".
> 2. Tap "Add" on the "Sample server" row ("Example documents that come with the app").
> 3. Back in the Library, the "Examples" folder of "Sample server" is listed. Open it and open
>    the example plan ("Plan: Resize photos before upload"). It has a table, a chart, a diagram
>    and a comment thread.
> 4. In the plan, tap the round menu button at the bottom right ("Document actions") and choose
>    "Comments" to read the thread, or "Table of contents". Touch and hold a table cell for its
>    menu. Tap the diagram's full screen button to zoom it.
>
> Nothing leaves the phone while you use the sample server. Pairing with a real server (Servers
> tab, "Add a server") needs a computer running `npx @karimsa/mdxserve serve`; a reviewer does not
> need that.

## Ads

Answer: **No, my app does not contain ads.**

Why: there is no ad SDK in `apps/mobile/package.json`, and the listing says so.

## Content rating

Category to pick in the IARC questionnaire: **Utility, Productivity, Communication, or Other**
(not "Social" or "Reference, News, or Educational").

Why: the app reads and comments on documents from the reader's own computer.

Answer **No** to every content question: violence, blood, fear, sexual content, nudity, crude
humour, profanity, drugs, alcohol, tobacco, gambling and simulated gambling.

For the interaction questions, answer:

| Question (check the wording in Play Console)                    | Answer | Why                                                                           |
| --------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------- |
| Can users interact or communicate with each other?              | No     | Comments are saved in the document, on the reader's own server                |
| Does the app share the user's location with other users?        | No     | It never reads location (no location permission, no location package)         |
| Does the app allow users to purchase digital goods?             | No     | No purchases                                                                  |
| Does the app contain user-generated content shared with others? | No     | The reader's own documents and comments go to their own computer only         |
| Does the app have unrestricted internet access or a browser?    | No     | It talks to the servers the reader pairs, and api.tailscale.com, nothing else |

Expect the rating to come out "Everyone" or the IARC equivalents (PEGI 3, ESRB Everyone).

## Target audience and content

- Target age groups: **18 and over** only. Tick no younger group.
- Appeals to children: **No**. Not designed for children, and the app is a developer tool for
  reading a coding agent's plans.
- Because no group under 18 is chosen, the Families policy does not apply and no further
  children's questions appear.

## News app

Answer: **No**, it is not a news app.

## Data safety

Answer the form from what the app does, not from the policy page.

What the app does (code):

- It has no account, no analytics, no ad, crash or attribution SDK (`apps/mobile/package.json`
  lists none).
- It sends documents, comments and pairing credentials only to the servers the reader pairs with
  (their own computer), and the reader's Tailscale API key only to `api.tailscale.com`, if the
  reader adds one (`src/tailscale/`). The developer receives none of it: there is no
  mdxserve server.
- On the phone it keeps the list of servers (AsyncStorage, `src/servers/storage.ts`), each
  server's session tokens and the Tailscale key in `expo-secure-store` (`src/servers/session-store.ts`,
  `src/tailscale/device-key-store.ts`, which are encrypted with a key in the Android Keystore).
- Permissions (read from the release APK with `aapt2 dump permissions`; `apps/mobile/app.config.ts` blocks the others): internet,
  network state, Wi-Fi state, camera. The camera is asked only when the pairing scanner opens;
  no image is kept or sent.

Answers:

| Question (check the wording in Play Console)                          | Answer                                                                                                                                                                                            |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Does your app collect or share any of the required user data types?   | **No.** Google counts data as collected when it is sent off the device to the developer or a third party. Nothing is sent to the developer.                                                       |
| Is all of the user data collected by your app encrypted in transit?   | Not asked once you answer "No data collected". If Play Console asks it anyway, answer **No** (below).                                                                                             |
| Do you provide a way for users to request that their data be deleted? | Not asked once you answer "No data collected". If asked: **No account exists, so there is nothing to delete off the phone; removing a server or uninstalling the app erases what the app keeps.** |

Encryption in transit, to answer accurately: the app also allows plain HTTP, by design, to the
reader's own computer on a local network or tailnet (`usesCleartextTraffic` in `app.config.ts`,
and it warns before plain HTTP to another machine, `src/servers/plain-http.ts`). A reader's
server is encrypted in transit only when they run it over HTTPS (a tailnet is encrypted by
Tailscale itself). So do not claim that all data is encrypted in transit. The honest position is
that no data reaches the developer, and what travels to the reader's own server is encrypted only
when that server uses HTTPS.

If you decide the documents and comments sent to the reader's own server count as collected data
(a stricter reading than Google's definition: ask Google if unsure), declare "Files and docs" and
"User-generated content" as collected, not shared, optional, for app functionality only, and
answer **No** to "encrypted in transit".

Save the privacy policy URL in the same section: `https://mdxserve.karim.build/privacy`.

## Government apps

Answer: **No**. The app is not made by or for a government.

## Financial features

Answer: **None**. The app has no banking, loans, payments, crypto or trading, and no purchases.

## Health

Answer: **None**. No health, medical or fitness features, and the app reads no health data
(no health permission or package).

## Other declarations Play Console asks

| Form                                | Answer                                                                                      |
| ----------------------------------- | ------------------------------------------------------------------------------------------- |
| Advertising ID                      | **No**: the app does not use it (no ad SDK; `AD_ID` is not in the manifest)                 |
| COVID-19 contact tracing and status | Not a tracing or status app                                                                 |
| Content ratings for a store listing | Done in "Content rating" above                                                              |
| Foreground service permissions      | None declared                                                                               |
| Photo and video permissions         | None declared: the app reads no photos or videos                                            |
| Export laws (if asked)              | The app's only encryption is the system's HTTPS: it is exempt from US export classification |

## The closed test

The account is personal and was created after 2023-11-13, so production access needs a closed
test with **12 testers opted in for 14 days in a row**.

1. Play Console, Test and release, Testing, Closed testing: create or use the default track.
   Name it `Closed test` (testers never see the name).
2. Create a release on that track and upload the first `.aab` by hand (from
   `eas build --platform android --profile production`). That fixes the package name and turns on
   the API.
3. Testers tab: add an email list (Gmail addresses) or a Google Group, with at least 12 people.
   Add 14 or more: some do not opt in.
4. Send the changes for review. When it is approved, copy the track's opt-in link ("Join on the
   web") and send it to the testers. Each tester opens it, taps "Become a tester" and installs
   from Google Play. The 14 days count from when 12 have opted in and stay opted in.
5. When the counter in Play Console reaches 12 testers for 14 days, apply for production access
   there, from the Dashboard.

Complete these before the track is reviewed: App access, Ads, Content rating, Target audience,
Data safety, Government apps, Financial features, Health, the privacy policy URL and the store
listing.
