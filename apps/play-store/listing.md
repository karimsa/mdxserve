# mdxserve on Google Play

Every piece of copy Google Play shows, in one place. Edit it here: the screenshots and
`yarn play-store upload` both read this file.

How it is read (`src/listing.ts`):

- Each level-two heading below is one field. Its value is everything up to the next one, as
  written, without the blank lines around it. No other line may start with two hashes and a
  space.
- Screenshots is a table of each image's shot id (`src/shots.ts`), headline and subtitle.
- Feature graphic is the one line of text shown on the 1024x500 graphic.
- URLs is a list of `- Label: value` lines. The contact email is public: Google Play shows it.
- Category is the one Google Play category the app is filed under.
- `yarn play-store test` checks Google Play's length limits and that no value names Apple's
  devices or store.

## App name

mdxserve

## Short description

Read and comment on your coding agent's plans from your phone.

## Full description

Review your agent's design docs like a PR, from your phone. Read the plan, comment on a line, and approve when the design holds up. Free and open source, with no account.

Your docs stay private. The app connects directly to your own computer, with no cloud and no central server in between.

A plan from a coding agent is easy to approve and hard to read. Give it a proper read wherever you are, so what gets built is what you agreed to.

SEE WHAT YOUR AGENT PLANS TO BUILD
Open the design docs, plans and notes from your computer, laid out for reading on a phone.

REVIEW A DOC LIKE IT'S A PR
Comment on a line, your agent revises, and you resolve the thread. Comments are saved in the doc itself, where your agent can read them.

KNOW THE DESIGN BEFORE YOU APPROVE
Zoom through your agent's diagram until every step makes sense.

READ THE DATA YOUR WAY
Sort a table, switch units, or copy a value in the unit you need. Your view changes and the doc stays as is.

KEEP YOUR DOCS ON YOUR OWN COMPUTER
Run the server yourself and your documents stay there. No cloud service, no analytics, no ads, no in-app purchases. The app collects no data.

WHAT'S IN THE APP

- Read your agent's markdown in a layout made for your phone
- Manipulate markdown tables like they're spreadsheets: touch and hold a cell to copy it, sort a column or switch units
- See numbers as charts and designs as diagrams you can zoom and pan by touch
- Select text to copy it or comment on it, so your agent can make changes or explain decisions
- Open the comments and the table of contents from the floating menu
- Search across folders and machines for the doc you need
- Read comfortably day or night in light and dark themes

GETTING STARTED

On your computer, run "npx @karimsa/mdxserve serve -w ." in your docs folder, then "npx @karimsa/mdxserve pair" and scan the QR code it shows. You can also pick a server on the same Wi-Fi, type an address, or list the servers on your tailnet with your own Tailscale API key, which stays on your phone.

The app reads and comments. It does not run agents or rewrite your documents.

Not affiliated with Tailscale Inc. Tailscale is a registered trademark of Tailscale Inc.

## Screenshots

| Shot     | Headline                           | Subtitle                                                               |
| -------- | ---------------------------------- | ---------------------------------------------------------------------- |
| reader   | See what your agent plans to build | Design docs, plans and notes from your computer, laid out beautifully. |
| comments | Review a doc like it's a PR        | Comment on a line, your agent revises, and you resolve the thread.     |
| diagram  | Know the design before you approve | Zoom through your agent's diagram until every step makes sense.        |
| data     | Read the data your way             | Sort and switch units in your view while the doc stays as is.          |

## Feature graphic

Review your agent's plans like a PR

## URLs

- Website: https://mdxserve.karim.build
- Privacy: https://mdxserve.karim.build/privacy
- Email: hey@karim.build

## Category

Productivity
