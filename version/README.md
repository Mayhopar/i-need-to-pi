# Version

Which version of [I need to Pi](../README.md) you have, at the bottom of [Pi Roam](https://github.com/earendil-works/pi)'s sidebar, and a card there when a newer one is out.

- **The card** says what changed, in up to three lines. **All changes** opens the [changelog](CHANGELOG.md).
- **Update** installs it, as the Plugins page would.
- **Download** is there instead where Pi can't update your copy. In a folder: put the new files in place of the old ones, in the same folder, and restart Pi. Pinned to a tag or a commit: remove it on the **Plugins** page and add `git:github.com/Mayhopar/i-need-to-pi` again.
- **✕** hides the card until the next version.
- **Discuss** opens the bundle's [thread on Discord](https://discord.com/channels/1456806362351669492/1585415875241054210).

The card is for the Pi's owners: only they can update. Everyone else sees the version alone. The collapsed sidebar and the phone show neither.

## How it works

Once a day your Pi asks GitHub for the changelog on this repository's `main` and compares its newest version with yours. The request says nothing about you or your Pi. With no connection the card just isn't there, and Pi asks again an hour later.

Turn the plugin off on the **Plugins** page and it asks no more.

## For a release

Give `package.json`, `plugin.json` here and the first heading of `CHANGELOG.md` the same new version; `node --test version/test/` says when they differ. The card shows on every Pi within a day of the push to `main`.

## License

[MIT](../LICENSE), with [third-party notices](../THIRD-PARTY-NOTICES.md).
