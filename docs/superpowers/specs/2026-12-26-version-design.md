# Version: design

An eighth plugin in this bundle, `local.version` in `version/`, title "Version", with its own switch.

## Intent

People who installed the bundle hear of a new version without looking for it. Pi's own notice says "1 plugin update" and
names a commit, never a version, and skips copies installed from a folder (the ZIP).

## What the person sees

- **Nothing, until a newer version is out.** The first build kept the version and Discuss in the sidebar all the time; the
  owner wants them on the card alone.
- **Then a card above the icons at the sidebar's foot,** for the Pi's owners (only they can update): the new version, the
  one they have and up to three lines of what changed. Below them, under the words, **All changes** (a link to the changelog
  on GitHub), and at the right **Discuss** (a button in Discord's purple with its mark, to the bundle's thread there) and
  **Update**, filled. The buttons have a tab's size. The card's ✕ hides it until the next version, on every device.
- **The versions first, what changed a step dimmer,** so the card reads in that order.
- **Where the card gets narrow,** All changes goes above the two buttons, which stay beside each other over the card's
  width, Update or Download taking what Discuss leaves; narrower still, Discuss is its icon alone, then the other too. At
  the usual text size the sidebar's least width (240 px) needs the first step alone.
- **Update** runs Pi's own update of the bundle. Why it couldn't is said in the card. A copy Pi can't update (a folder,
  a pinned tag or commit) has **Download** in its place, the ZIP.
- Nothing in the collapsed sidebar or on a phone.

## The check

- Once a day, one request from the Pi's server to GitHub for `version/CHANGELOG.md` on `main`. Nothing about the person or
  their Pi goes with it. No answer: nothing is said, and it asks again an hour later.
- That file is the bundle's changelog: its first heading is the newest version, the entries above the running version's
  heading are what changed since. Pi's own Plugins page shows the same file.
- A running version newer than GitHub's (a working copy) shows no card.

## Releases

Every release gets a number: `package.json`, `version/plugin.json` and the first heading of `version/CHANGELOG.md` say the
same one (a test holds them together). Each is also published on GitHub's Releases page after the push, tagged `v` and its
number, with its lines of the changelog as the notes (`version/README.md`). That page is for people: the card never reads it.

0.0.3 is the first with the card, released on 2026-12-26. The owner started the numbers again there, which no card could
trip over: no copy out there had one yet. It lists what went out after 1.8.0 unnumbered. People on 1.8.0 or older see the
card only from their next update on. From here on numbers only go up: a lower one shows no card.

## Approaches

1. **Read the bundle's changelog on GitHub** (picked): a version and words, for every way to install it.
2. Pi's own update check: a commit instead of a version, no words, nothing for a folder.
3. GitHub releases as the source: the same answer, but a version with its release forgotten would never be told.

## Not in it

A note after an update ("what's new"), a check on demand, other languages.
