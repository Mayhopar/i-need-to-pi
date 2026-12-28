# Talk: design

A tenth plugin in this bundle, `local.talk` in `talk/`, title "Talk", with its own switch: contacts in the sidebar, a
private conversation with each, and voice calls.

## Intent

The owner builds in Pi Roam together with another developer ("she develops in Roam with me and we need to do it together. Figma
designers use figma talk not whatsapp to talk"). Talking belongs where the work is. Pi has roles, sharing and a chat mode inside an agent chat, but no contacts, no conversation between two people, and no voice. What people say in
chat mode goes to the agent and its model with the next message; Talk is what the agent does not get.

## Goals

- People the owner works with stand in the sidebar, whether or not they are in any agent chat.
- Bringing one into an agent chat is a drag and a confirmation.
- Messages and calls that agents, model providers, backups and Radius cannot read or hear.
- A call that goes on while both move around Pi, from a conversation or from a shared agent chat.

## Must never happen

- An agent reads a conversation, through a tool, Pi's store or a backup.
- A contact sees an agent chat nobody shared with them, or the owner's list of contacts.
- A drop shares something before the person confirmed it.
- Talk claims more privacy than it has ("What it protects, and what not").
- A call ends because someone opened another chat.

## What the person sees

```text
┌──────────────────────┬────────────────────────────────────┐
│ + New                │ Kim   Here now              [Call] │
│ Search               ├────────────────────────────────────┤
│                      │ Kim: is the deploy up?             │
│ Chats                │             Yes, five minutes ago  │
│   Deploy fix     (K) │                                    │
│   Landing page       │       Voice call, 12 min           │
│                      │                                    │
│ Contacts           + │                                    │
│ ● Kim                │                                    │
│   Leo                │ [ Message Kim…                   ] │
└──────────────────────┴────────────────────────────────────┘
```

### Contacts

- **A section "Contacts" in the sidebar, under the chats,** the last talked to first. A dot marks unread messages, as on
  a chat. A press opens the conversation in the main area, where agent chats open.
- **Only the Pi's owners add contacts** (the +). Another owner can be a contact too. "The owner" below is whoever added the
  contact: they let in its devices and remove it. Two people have one conversation, whoever adds the other second.
- **The + lists** the people already on this Pi, then **Invite someone new**: a name, and a link to send, good for one person
  and seven days. The link opens that one conversation and nothing else on the Pi. Until the person opens it the contact says
  "Invited", and the conversation offers the link again, or a new one once it ran out or the inviter used it up by opening it.
- **A contact sees** the owner under their own Contacts, that one conversation, and the agent chats shared with them.
  Contacts don't see each other in Talk. In an agent chat shared with several, they see each other as in Pi today. With no
  chat shared, opening the Pi opens the conversation, not a start screen they can't use.
- **A contact's ⋯ menu** (owner): Call, Share a chat…, Devices, Copy invite link (while invited), Remove contact….
- **Removing a contact** deletes the conversation for both and ends their access to it. The question names the agent
  chats shared with them directly and offers, ticked, to take them out of those too.

### Sharing an agent chat

- **Drag a contact onto a chat in the sidebar** (a pinned one too). A frame marks the chat it would go to. Letting go opens
  the popup **Share chat**, with the person filled in. Nothing is shared until **Share** is pressed.

```text
┌─ Share "Deploy fix" ─────────────────────────────┐
│ (K) Kim                                          │
│ ○ Watch      Reads the whole chat and the files  │
│              in its folder, sees its terminals   │
│ ● Take part  Also writes to the agent, which     │
│              works on this Mac                   │
│ ○ Work on it Also types in terminals, opens and  │
│              changes any file on this Mac        │
│                              Cancel      Share   │
└──────────────────────────────────────────────────┘
```

- The three are Pi's Viewer, Participant and Editor, with what Pi gives each (Editor changes the chat's settings too). Take part
  is chosen at first, as in Pi's own Share. "This Mac" is the name of the machine the chat works on. Someone who is in the chat already: their role is chosen, and the button says Save.
- **Without a mouse, and on a phone:** Share a chat… in the contact's menu picks the chat and opens the same popup. Pi's own
  Share… in a chat's ⋯ menu stays as it is and lists the same people.
- Only who may share a chat can drop on it; other rows show no frame. A project takes no drop.

### A conversation

- **Text, code blocks, pasted or dropped screenshots, and links to agent chats.** Enter sends, Shift+Enter makes a line.
  Markdown's code (inline and fenced) is drawn as code, a web address as a link; everything else is plain text.
- **A link to an agent chat** is drawn with the chat's name for a reader who may open it, and opens it in Pi. For one who may
  not, it says "A chat not shared with you"; for a sender who may share it, it offers **Share with Kim…** (the popup above).
- **Send to Pi…** on a message: pick a chat you may write in, change the text, send it as your own message. Only that text
  goes.
- **Here now** in the header while the other has this Pi open, so one knows whether a call will ring.
- Days are divided, times shown as in Pi's transcript. Older messages load on scrolling up.

### New devices

A device is one browser at one address of the Pi, or the Mac app.

- **A contact is expected to have a Radius account,** which is how Pi knows them again on another device; on a Pi with its own
  address, Pi's **Sign in another device** does the same. The invite's popup and the contact's first page say so. Someone without
  one can join too, but is known only by the browser they joined in: once that is lost, the owner removes them and invites them
  again, and their old messages are gone.
- **A contact's first device** is let in as it joins, by the browser that added the contact; any other one of the owner's asks,
  with the number. A device that was there before it is named to the contact. **Every later one waits:** it says "Oleg has to let this device in", and
  the owner's conversation says "Kim is on a new device: Chrome on Windows, today 14:02", with **Allow** and
  **Not them**. Allow brings back every old message. Until then nothing can be read or written there.
- **The owner's own new device** is allowed the same way from one of theirs, or by the **recovery code**.
- **The recovery code** is shown once, before the first contact is added, with Copy; the owner confirms having saved it. A new
  one can be made in Devices from an allowed device and ends the old one.
- **Every device and the code lost:** Start over. The owner's old messages are gone for them; each contact is told so, and
  must press Continue before anything is sent to the new device.
- **Devices** (contact's menu, and one's own from the + menu) lists them with Remove. A removed device gets nothing sent after.
- **Both sides of an ask show a number,** three groups of four digits: on the new device, and beside Allow. They are the same
  only if both see the same new device and the same first device of the owner's; Allow is for when they match.
- **Check it's them** in the conversation's menu shows a short code, six groups of four digits, and both sides' devices, the same
  on both sides, to go through together once.

### Calls

```text
┌─ Kim calls you ─────────────┐   ┌─ On a call ───────────────────────────┐
│ (K) Kim is calling          │   │ (K) (L)  Deploy fix  12:04  Mute  End │
│        Decline    Answer    │   └───────────────────────────────────────┘
└─────────────────────────────┘
```

- **Call in a conversation** rings the other for 45 seconds with sound, on a card over any page of this Pi, in every open
  one; answering or declining on one ends it on all. Not answered, or Pi not open: the conversation gets "Missed call", and
  counts as unread. A call that took place leaves "Voice call, 12 min".
- **Call in an agent chat shared with others** (in the chat's header) rings nobody. The others with that chat open see who is
  on the call and **Join**; its row in the sidebar has a small mark while a call is on. Everyone who may open the chat may
  join, those who only watch too. At most six people; the next one reads "This call is full".
- **The call's bar** stands at the bottom of the window over every page: who is on, the chat's or person's name (a press
  opens it), the time, Mute and End. Moving between pages changes nothing.
- **Updating Talk itself ends a call**; updating or switching another plugin doesn't.
- **One call at a time.** Joining or answering another ends the one you are on; the button says so.
- **A network that changes** (Wi-Fi to a phone's) doesn't end a call: the bar says "Reconnecting…" while it finds a new way.
- **A page that reloads** drops out; while someone is still on the call it offers Join. A call between two ends when one has
  been alone for 30 seconds.
- **Guests through Radius** talk from a small window that opens with Call, Answer or Join, since Radius gives a shared Pi's
  page no microphone. It shows the same bar. Closing it, or the Pi page it came from, ends the call. A blocked popup is said,
  with a button to try again. The Mac app opens no such windows, so a guest there is told to use a browser for calls.
- **What can go wrong is said in words:** a browser too old for Talk's encryption (then no conversation opens in it), no
  microphone, microphone refused (and where to allow it), no way to connect on this network (for an owner with a link to the
  relay's setting).
- Nothing is recorded or written down, and no agent is on a call.

### Settings

One section, for owners: **Relay for calls**, off at first. Cloudflare's TURN key id and secret, with a link to where they come
from, a test, and what it costs as Cloudflare says (free up to 1,000 GB, then $0.05 per GB, on 2026-12-26).

## What it protects, and what not

| From | Messages and screenshots | Calls |
| --- | --- | --- |
| Agents (tools, Pi's store and files) and model providers | Cannot read them, nor add a device or write as someone unnoticed | Cannot hear them |
| Backups, Radius, Cloudflare | Cannot read them | Cannot hear them |
| Another owner of the same Pi | Sees that the conversation exists, not what is in it | Cannot hear them |
| **Whoever changes the page's code:** this Pi's owner, an installed plugin, an agent let to edit plugins | **Not protected** | **Not protected** |
| **A program that takes over the browser** or its stored profile on someone's computer | **Not protected** | **Not protected** |

An agent made Admin of Global, or one with a shell on the Pi's own machine, can take an invite link before the person opens it, or
end a contact's access. It cannot join a conversation that has its two people; one that came first is among the contact's devices, which both can look at,
and is named to the real contact when they come.

Pi's server still knows who talks to whom, when, how much, the devices' names, and who is on a call. Browsers ask Cloudflare's
free address service (STUN) for their own address when a call starts, so Cloudflare sees that address, and the people on a call
see each other's. The README says all of this in these words, and that the design has had no outside audit. Messages typed inside
an agent chat reach the agent as before; the call's bar and the conversation never suggest otherwise.

There is no fresh key per message (what Signal does): a device let in later must read the old messages, which is what the owner
chose, so a stolen device's key opens what that device could read.

## How it maps onto Pi Roam

Checked against the source of Pi Roam 1.12 and 1.10, the bundle's least version, without running it. On 1.10 the chats' Archive
is part of their section, so Contacts stands below it there.

| Part | Pi Roam's API |
| --- | --- |
| A contact | A thing kind, `talkPlugin.thing("conversation", …)`, one per contact, living in Global. **A thing of Global comes down to everyone with a role anywhere below,** at Participant, so every tick of it is `for: "people"` and `atLeast: admin`, with `placeAtLeast: admin`, and its two people are given Admin on that one thing. The server also keeps the two and admits nobody else, another owner included, to anything but the fact that it exists. No agent gets a tick at any role. The things are all named "Conversation"; names come from Talk's own object, since an Admin of a place below can count the bare rows. No `make`: Talk's server code makes one for an owner (`admitOwner`, `makeThing`). A view with `area: "main"` gives it an address and the main area. |
| Its row | Pi lists every kind with a view at the top of its level. A `CodingRailRows` entry for the kind draws a marker in the row, and a stylesheet rule hides rows that have it. Global's Settings still lists the things. |
| The invite | `Workspace.invite({ target: { thing }, role: "admin", uses: 1, note })`: Pi's own link to one thing. Pi's invite page asks for the name. The first person who comes in by it becomes the contact, unless it is the inviter; the server then holds the pair fixed. An existing person gets the role on the thing by `setRole`. |
| The section | `CodingRailSections`, `slot: "body"`, `order: 70` (the chats are 50, Archive 90), from one object for every signed-in person that answers only their own contacts. |
| The drop | The section's rows start a drag with Pi's person mention (`dragMentions`, so a drop on a chat's composer mentions them) and a type of Talk's own. The chat's rows are found as Framelift's drag finds them (`[data-coding-item-of]`, `[data-coding-pinned-item]`), the one part that leans on Pi's markup: if it changes, Share a chat… still works. Framelift's drag must ignore a contact's row. |
| Sharing | `Workspace.setRole({ party, role })` as the person, on the session. Whether a row takes the drop is that session's `can.share`. |
| Unread | Talk's own table and object: Pi's marks can't be read back by someone with no role at Global. |
| Here now, and who is on a call | Presence by holding (`host.references`), as Pi's `SessionPresence`: nothing stored or timed, a closed tab is gone. |
| Rooms | One object per conversation or session with who is on it and one event for connection messages. A conversation's admits its two people. A session's admits whom `SessionAccess` lets in, people only, and ends with their access. |
| The call | The connection and the sound live in an object outside the page's components; a `pageHold` draws the bar and the card on every page, for guests too. Pi mounts the page's components anew when any plugin's page code changes. |
| The mark on a chat with a call | A stylesheet rule on the chat's row (`[data-coding-row]`): the row's look belongs to Coding, and Framelift replaces its view. |
| Send to Pi | The person's own message, put into the chat by the server (`SessionControl`), once `SessionAccess` says they may send there. |
| Screenshots | Encrypted before they leave the page, at most 10 MB each, in pieces of 384 KiB through the conversation's own object. Built so instead of by routes at one-time addresses: the same admission as a message, no address to hand out, and no limit of a relay's to find out. A message from a page above 1 MiB would close its link. |
| The page's rules | Talk adds `blob:` to the images Pi's page may show. The ring is made with Web Audio, since a sound from a `blob:` address is blocked. |
| The relay's secret | Pi's `Secrets`, on a seeded settings thing. The server asks Cloudflare for credentials that last as long as a call may (12 hours) and gives them to people who join one. |

**No packages.** The bundle installs from a ZIP without Node.js, so Talk uses what the browser has.

### Keys

- Each device makes a signing pair (Ed25519) and a sealing pair (X25519) with the browser's own cryptography, not extractable,
  kept in IndexedDB. The Mac app's kind of web view has both (checked on macOS 27). Chrome has them only since 2025, so Talk
  tries both at the start.
- A conversation has a random 256-bit key, sealed to every allowed device (HPKE, RFC 9180, written on the browser's
  cryptography and tested with the RFC's published vectors). A message or screenshot is encrypted with it (AES-256-GCM), bound
  to its conversation, key number, sender and id, and signed by the sending device. A page shows nothing whose signature fails;
  it says a message could not be checked.
- **Whose device it is** rests on signatures, on what a device saw before (the two people, each list's first device, who was taken
  out, the newest key) and on numbers people compare, never on the server's word. A list that is not what a device knew stops it
  until the person says Continue. The recovery code signs the owner's first device as it is made, so a new browser that types it
  goes by that and not by what the server shows. The owner's devices are a chain from their first: each new
  one is signed by an allowed one. The contact's page keeps the owner's first key from the moment it joined and follows the chain. The
  contact's later devices are signed by the owner's (Allow). The contact's first is signed by the owner's page when it next opens;
  until then it can already write, since it makes the conversation's first key itself. Nothing but the invite link vouches for that
  first device: whoever opens the link first is the contact, which is what the short code is there to check.
- **The recovery code** is 128 random bits as text; the pairs made from it are one more device in the owner's chain.
- **Removing a device** makes a new conversation key, sealed to those left; nothing is sent before there is one. Allowing one seals
  every key so far to it.
- **The numbers** are twelve digits each, a million rounds of hashing apart from what they stand for, so that looking for another
  key with the same number takes too long. The short code is the owner's half and the contact's, each from their first device.
- **A message carries when it was sent**, under its signature. One the server shows elsewhere says so, one put in twice is not shown.
- **Calls** use WebRTC, which encrypts between the browsers. The connection messages, with each side's fingerprint, are signed by the
  device and, in a conversation, encrypted with its key. In an agent chat's call, someone the owner's signatures don't cover (shared
  with through Pi, no contact, or the contact of another owner) is on this Pi's word alone, and their name says "Not checked".
- **Let in per conversation:** a browser has one pair of keys, and each conversation its own list of devices let in. Someone who is the
  contact of two owners is let in by each.

## Checked so far

- The Mac app may use the microphone (its declarations), and its kind of web view offers it on a local address.
- Radius's page gives a shared Pi's frame no microphone and the owner's own one (read in its code on 2026-12-26).
- In Chrome, in a frame with those same limits, a window opened from it got the microphone, and a call driven from the frame ran in
  it with sound both ways. Made-up microphone, one computer.

**Not checked, and first to try in the calls part:** the real Radius page, Safari and Firefox there, and two networks. If the window
fails in a browser, its guests are told to use another or the Pi's own address.

## Approaches

1. **Our own plugin on Pi's people and roles** (picked): contacts, sharing and calls are one thing with Pi's chats. Costs an
   encryption design of our own, unaudited.
2. Matrix inside Pi: people anywhere and an established encryption library, but an account for everyone, a call server, and
   contacts that are not Pi's people, so no dragging one into a chat.
3. Signal through its unofficial client: messages decrypted on the Mac, where agents work.
4. Real phone numbers through Twilio: neither private nor where the work is.

Within 1: calls go directly between browsers rather than through a media server, which would have to run somewhere; that sets the
limit of six. The browser's WebRTC is used directly, with MDN's "perfect negotiation" for both sides. Looked at on 2026-12-27 and not
taken: Trystero (small, MIT, but a package, and what it adds, finding each other without a server, Pi does already), PeerJS and
simple-peer (packages, last released in 2025 and 2022), LiveKit (needs a media server; the way to go if six is ever too few). Pi's
chat mode was not built on, since what is said there goes to the agent.

## Size and order

A project in three parts, each usable alone and in commits of its own:

1. Contacts, conversations, devices, sharing.
2. Calls between two people, the guests' window, the relay.
3. Calls in agent chats.

Nothing is released before a real call between the owner and a second person on another network.

## Left to the builder

File layout, tables and wire shapes, limits on text and history pages, the sound of the ring, exact words, how each part is tested
(pure logic with `node --test`, pages on Pi's test server and headless Chromium with its made-up microphone, as Tasks), the
bundle's README, pictures, changelog and version.

## Not in it

Groups, video, screen sharing, voice messages, files other than pictures, reactions, replies, editing or deleting one message,
search in conversations, a choice of microphone, notifications while Pi is closed (the owner chose missed calls), contacts across
two Pis, moving a contact to a new sign-in by a new link, contacts of contacts, agents in Talk, texts in other languages.
