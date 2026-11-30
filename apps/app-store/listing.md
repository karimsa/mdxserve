<!--
The App Store listing: every piece of copy App Store Connect shows, in one place. Edit it here.
src/listing.ts reads it, so keep its shape:

- Each "## " heading below is one field, and the field's value is everything up to the next
  "## " heading, as written, without the blank lines around it. Nothing else may start a line
  with "## ".
- Screenshots is a table with one row per image: its shot id (src/shots.ts), headline and
  subtitle.
- URLs, Categories and Review contact are lists of "- Label: value" lines.

The Storybook stories take each image's headline and subtitle from here. `yarn app-store
metadata` writes fastlane deliver's folder from it (fastlane-metadata/), and
`yarn app-store test` checks Apple's length limits. The review contact's phone number is not
kept here: it is read from ~/.appstoreconnect/review-phone.txt when the folder is written.
-->

# mdxserve on the App Store

## App name

mdxserve

## Subtitle

Review your agent's plans

## Promotional text

Review your agent's design docs like a PR, wherever you are. Comment on a line, your agent revises, and you resolve the thread. Your docs stay on your computer.

## Keywords

markdown,mdx,reader,viewer,design,doc,comment,diagram,mermaid,chart,table,ai,coding,spec,notes,local

## Description

Review your agent's design docs like a PR, from your iPhone. Read the plan, comment on a line, and approve when the design holds up. Free and open source, with no account.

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

- Native reader for Markdown and MDX, with a table of contents
- Tables you can sort, with unit switching and in-cell bars
- Charts, and Mermaid diagrams with full screen zoom
- Comments on selected text or a table cell, in threads you resolve
- Search across folders
- Light and dark
- Laid out for iPhone Duo, folded or unfolded
- A built-in sample server, so you can try the app with nothing set up

GETTING STARTED

Run "npx @karimsa/mdxserve serve" in a folder on your Mac or PC and scan the QR code it shows. You can also pick a server on the same Wi-Fi, type an address, or list the servers on your tailnet with your own Tailscale API key, which is kept in the iOS keychain.

The app reads and comments. It does not run agents or rewrite your documents.

Not affiliated with Tailscale Inc. Tailscale is a registered trademark of Tailscale Inc.

## Screenshots

| Shot      | Headline                           | Subtitle                                                               |
| --------- | ---------------------------------- | ---------------------------------------------------------------------- |
| reader    | See what your agent plans to build | Design docs, plans and notes from your computer, laid out beautifully. |
| comments  | Review a doc like it's a PR        | Comment on a line, your agent revises, and you resolve the thread.     |
| diagram   | Know the design before you approve | Zoom through your agent's diagram until every step makes sense.        |
| data      | Read the data your way             | Sort and switch units in your view while the doc stays as is.          |
| duo-inner | Unfold for the whole picture       | On iPhone Duo, diagrams spread across the open screen.                 |
| duo-outer | Folded, the controls move aside    | They sit in iPhone Duo's side bar, so the diagram keeps the screen.    |

## URLs

- Marketing: https://mdxserve.karim.build
- Support: https://mdxserve.karim.build/support
- Privacy: https://mdxserve.karim.build/privacy

## Categories

- Primary: DEVELOPER_TOOLS
- Secondary: PRODUCTIVITY

## Copyright

2026 Karim Alibhai

## App Review notes

mdxserve is a free, open-source reader for Markdown and MDX folders that the user keeps on their own computer. The user runs the open-source mdxserve server (npm package @karimsa/mdxserve) on their Mac or PC, and this app is a client for it. There is no mdxserve account, no sign-in, no cloud service run by the developer, no analytics, no ads, no in-app purchases and no AI features in the app.

HOW TO REVIEW WITHOUT A SERVER
On the first screen, tap "Don't have a server yet? Try the sample server", then Add. The sample server comes with the app and runs on the device, so every feature works with no network. It is a normal feature any user can add or remove.
- Library > Examples: open "Plan: Resize photos before upload", then "Markdown tour", "Builtin components", "Charts and data visualization" and "Data tables".
- In a document: the Contents button opens the table of contents. Touch and hold a table cell for its menu. Tap a diagram, then its full-screen button.
- Select text in a paragraph and choose Comment to start a thread. The Comments button lists threads. Sample comments are kept on the device.
- Search tab: search the sample documents.
- Servers > Sample server: Reset sample server, or Remove server.

CONNECTING TO A REAL SERVER
- Add a server finds servers on the same Wi-Fi with Bonjour (_mdxserve._tcp), which is why the app asks for Local Network access. If it is denied, the user can still scan a code or type an address.
- Scan uses the camera only to read the QR code the server shows. No image is kept or sent.
- Settings > Tailscale (optional): a user can paste their own Tailscale API key so the app lists their own tailnet devices. The key is kept in the iOS keychain and sent only to api.tailscale.com. mdxserve is not affiliated with Tailscale Inc.

APP TRANSPORT SECURITY
Servers run on the user's own computer, usually on a home network with no HTTPS certificate. NSAllowsLocalNetworking allows plain HTTP to .local names and local IP addresses only. Plain HTTP is also allowed to the Tailscale ranges 100.64.0.0/10 and fd7a:115c:a1e0::/48 and to *.ts.net, whose traffic Tailscale already encrypts (WireGuard). There is no NSAllowsArbitraryLoads. The app shows a "Not encrypted" badge for plain-HTTP servers on another machine.

PRIVACY
The developer collects no data. Documents and comments travel only between the app and the user's own server. Pairing sessions are kept in the keychain and end with Remove server.

ENCRYPTION
Only HTTPS through the operating system and the system keychain (ITSAppUsesNonExemptEncryption = NO).

## Review contact

- First name: Karim
- Last name: Alibhai
- Email: hey@karim.build
