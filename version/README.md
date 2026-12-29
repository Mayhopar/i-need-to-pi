# Version

A card at the bottom of [Pi Roam](https://github.com/earendil-works/pi)'s sidebar when a newer version of [I need to Pi](../README.md) is out. Until then there is nothing to see.

- **The card** says which version you have and what changed since, in up to three lines. **All changes** opens the [changelog](CHANGELOG.md).
- **Update** installs it, as the Plugins page would.
- **Download** is there instead where Pi can't update your copy. In a folder: put the new files in place of the old ones, in the same folder, and restart Pi. Pinned to a tag or a commit: remove it on the **Plugins** page and add `git:github.com/forktheseguys/i-need-to-pi` again.
- **✕** hides the card until the next version.
- **Discuss** opens the bundle's [thread on Discord](https://discord.com/channels/1456806362351669492/1585415875241054210).

The card is for the Pi's owners: only they can update. It isn't in the collapsed sidebar or on a phone.

To see your version at any other time, open **Version** on the **Plugins** page.

## How it works

Once a day your Pi asks GitHub for the changelog on this repository's `main` and compares its newest version with yours. The request says nothing about you or your Pi. With no connection the card just isn't there, and Pi asks again an hour later.

Turn the plugin off on the **Plugins** page and it asks no more.

## For a release

Give `package.json`, `plugin.json` here and the first heading of `CHANGELOG.md` the same new version; `node --test version/test/` says when they differ. The card shows on every Pi within a day of the push to `main`.

After the push, publish the version on GitHub's Releases page too, tagged `v` and its number, with its lines of the changelog as the notes:

```sh
gh release create v0.0.4 --target main --title 0.0.4 --notes "…"
```

## License

[MIT](../LICENSE), with [third-party notices](../THIRD-PARTY-NOTICES.md).
