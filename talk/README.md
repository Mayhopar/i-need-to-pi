# Talk

Contacts and private conversations for [Pi Roam](https://github.com/earendil-works/pi): the people you build with, in the sidebar under your chats.

- **Add a contact** with **+** beside Contacts: someone who is on your Pi already, or someone new, by a link you send. The link works once, for seven days, and opens your conversation and nothing else on your Pi. Only owners of the Pi add contacts.
- **Write** text, code (`` `inline` `` or in fences), links and pictures up to 10 MB: paste a screenshot, drop a file, or press +.
- **Share a chat** by dragging the contact onto it in the sidebar, or with **Share a chat…** in their ⋯ menu. A popup asks what they may do: **Watch**, **Take part** or **Work on it** (Pi's Viewer, Participant and Editor). Nothing is shared before you press Share.
- **Link to a chat** by pasting its address: it shows the chat's name to whoever may open it, and offers to share it with your contact if they can't.
- **Send to Pi…** beside a message passes it to an agent chat you choose, as your own message. You can change the words first. Only they go.
- **Here now** says that the other one has this Pi open.

Your contacts see you, your conversation and the chats you shared with them. They don't see each other, unless you shared one chat with several.

## New devices

The key to your conversations stays in the browser, so a new one has to be let in.

- **A contact's new device:** your conversation says so, with **Allow** and **Not them**. Allow gives it everything said so far.
- **Your own:** press Allow in the sidebar on a device you already use, or type your **recovery code** on the new one. You get the code once, before your first contact. **Your devices…** under + makes a new one, and removes a device you lost.
- **Compare the number before you press Allow.** The new device shows one, and so does the question. If they differ, someone else is asking under its name: press Not them. The new device then asks you whether it was really allowed, before it shows or sends anything.
- **All devices and the code lost:** **Start over**. Your old messages are gone for you. Your contacts are told, and go on once they say so.

**Your contacts should sign in with Radius.** That is how Pi knows them again on another device. Someone who joined by the link without an account is known only by that browser: if it is lost, remove them and invite them again.

**Check it's them…** in a conversation's ⋯ menu shows a number and both sides' devices, the same for both of you. Go through them together once, in person or on a call you trust. Whoever opens the invite link first is the contact, and this is how you make sure it was the right person: a device neither of you knows is someone else's.

## What it protects, and what not

Messages and pictures are encrypted on your device and opened on your contact's. Your Pi's server, its backups, Radius, your agents and their models get only what they can't read. An agent has no tool for Talk, and one that looks in Pi's files finds nothing it can open. One that changes them can't let a device in, read what you say or write in your name: your pages check every device, key and message against what your own devices signed and what they saw before, and say so when something doesn't fit.

**It does not protect you from whoever can change the page itself:** the owner of the Pi, a plugin installed on it, or an agent you let edit plugins. Nor from a program that takes over your browser or its stored profile.

Pi's server still knows who talks to whom, when and how much, and what the devices call themselves. An agent with a shell on the Pi's machine, or one you made Admin of Global, could open an invite link before the person does (it then stands among their devices under **Check it's them…**, and the person is told that a device was there before theirs), leave messages out, or delete a conversation. Signed in as you it can ask to be let in, which is what the numbers are for.

There is no new key for every message, as Signal has: a device you let in later has to read the old ones. Whoever steals a device with its keys can read what it could read. The encryption is made of standard parts (HPKE, AES-256-GCM, Ed25519, X25519) with what the browser has, but the design is this plugin's own and **nobody outside has audited it**. What you write in an agent's chat still goes to the agent, as ever.

It needs a browser of 2025 or later, and one that keeps data: not a private window.

## License

[MIT](../LICENSE), with [third-party notices](../THIRD-PARTY-NOTICES.md). Icons from [Lucide](https://lucide.dev).
