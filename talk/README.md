# Talk

**Private chat in Pi, with the people you build with.** Contacts under your chats. Encrypted, so your agents don't read along.

![A conversation with Kim in Pi: her screenshot, text and code, the contacts in the sidebar under the agent chats](assets/readme/conversation.webp)

## Install

Needs [Pi Roam](https://github.com/earendil-works/pi) 1.10 or later.

1. **Plugins → Add plugin.** Paste `git:github.com/forktheseguys/talk`
2. **Look up**, then **Install**. Press **Cmd+R** (Ctrl+R on Windows and Linux).
3. In the sidebar, press **+** beside **Contacts**. Type a name, send them the link.

Says "installing its dependencies failed"? Pi needs [Node.js](https://nodejs.org) to install from GitHub. Or [download the ZIP](https://github.com/forktheseguys/talk/archive/refs/heads/main.zip), unzip it somewhere it can stay, and paste that folder's path in step 1 instead.

**The person you invite installs nothing.** They open your link in a browser and join your Pi. For someone on another computer your Pi needs an address others can open: turn on **Remote access** under Global → Radius.

Also part of [I need to Pi](https://github.com/forktheseguys/i-need-to-pi). Install one, not both.

Early days: this is 0.1.0. Tell us [what broke](https://github.com/forktheseguys/talk/issues).

## Use it to

### Write

Text, code (`` `inline` `` or in fences), links and pictures up to 10 MB: paste a screenshot, drop a file, or press **+**. **Here now** says that the other one has your Pi open.

### Bring someone into an agent chat

Drag them onto it.

![Kim dragged from the contacts onto the chat "Fix the header", which gets a frame](assets/readme/dragging.webp)

Say what they may do. Nothing is shared before you press **Share**.

![The popup after the drop: Watch, Take part or Work on it](assets/readme/share.webp)

No mouse? **Share a chat…** in their ⋯ menu does the same. Paste a chat's address into your conversation, and it shows the chat's name to whoever may open it.

### Pass a message on to an agent

**Send to Pi…** beside a message. Pick a chat, change the words. Only they go, as your own message.

![Send to Pi: the chat picked, Kim's words quoted, a line added below](assets/readme/send-to-pi.webp)

## Good to know

- Only owners of a Pi add contacts. The invite link works once, for seven days, and opens your conversation and nothing else.
- The conversation lives on the Pi of whoever sent the invite. Two Pis don't talk to each other.
- Your contacts see you, your conversation and the chats you shared with them. They don't see each other, unless you shared one chat with several.

## New devices

Pi's sign-in says who someone is: a browser signed in as Kim is Kim's. You both see a line in the conversation when one of you is on a new device, at the time it came in, and the line stays.

- **A contact's new device, and yours signed in with Radius:** nothing to press. It writes and reads what is new at once. The old messages come as soon as a device of either of you that has the key opens Pi. What can't be read yet stays unread.
- **Yours opened with a link** waits. Any program on the Pi's machine can make a sign-in link of yours, and agents do, to look at pages. Press **Ask my other devices** there, then **Allow** in the sidebar on a device you already use. **Not me** refuses it; it may ask again. A link from **Sign in another device** waits too, since a browser opened by the machine's link can make one.
- **Your very first browser** comes in by itself, however it was opened, when you add a contact on it. Merely opening Pi with a link lets no browser in, and one opened with a link when you had others waits, whatever becomes of those.
- **With none of your other devices signed in** there is nobody to ask. The waiting browser says so, and you press **Use this browser** there. Signed in with Radius there is nothing to press.
- **At most 50 browsers** of yours can read your messages. The next one is told so, until you end a sign-in you no longer need.
- **A lost device:** end its sign-in in **Your settings → Sign-ins and security → Sign-ins**, and with Radius sign it out there too. It gets nothing written afterwards. The old messages it had stay on it.

If neither of you has a device with the key any more, the old messages are gone.

**Your contacts should sign in with Radius.** That is how Pi knows them again on another device. Someone who joined by the link without an account is known only by that browser: if it is lost, remove them and invite them again. Whoever opens an invite link first is the contact, so send it where only they read it.

## What it protects, and what not

Messages and pictures are encrypted on your device and opened on your contact's. Pi's server, its backups, Radius, your agents and their models get only what they can't read. An agent has no tool for Talk, and one that looks in Pi's files finds nothing it can open. A message that was changed is shown as broken.

**Pi's word is what it rests on.** Pi runs where your agents do. An agent, or anyone, who sets out to change Pi's store, its files or Talk's code is not kept out. Nor is a plugin you install, or a program that takes over your browser or its stored profile.

**A browser opened with a link is signed in as you.** It doesn't get your messages while it waits, but it can do what you can in Pi. A program signed in as you by such a link could end your devices' sign-ins and press **Use this browser** itself: it sets out to, and is not kept out. You would find yourself signed out everywhere, and a new device named in your conversations. It could also delete a conversation, or open an invite link before the person does.

Pi's server knows who talks to whom, when and how much, and what the devices call themselves. It could leave out, delay or reorder messages.

There is no new key for every message, as Signal has: a device that comes later has to read the old ones. Whoever steals a device with its keys can read what it could read. The encryption is made of standard parts (HPKE, P-256, AES-256-GCM) with what the browser has, but the design is this plugin's own and **nobody outside has audited it**. What you write in an agent's chat still goes to the agent, as ever.

It needs a browser that keeps data: not a private window.

The pictures show Pi with the look of [I need to Pi](https://github.com/forktheseguys/i-need-to-pi). Talk works with any look.

## Not yet

- No voice calls. They are planned.
- No groups, reactions, replies, or files other than pictures.
- No notification while Pi is closed: a dot waits for you.

## Work on it

What Talk does is written down in [its own repository](https://github.com/forktheseguys/talk/tree/main/openspec/specs), as [OpenSpec](https://github.com/Fission-AI/OpenSpec) reads it.

## License

[MIT](../LICENSE), with [third-party notices](../THIRD-PARTY-NOTICES.md). Icons from [Lucide](https://lucide.dev).
