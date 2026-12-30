# Talk: design

A tenth plugin in this bundle, `forktheseguys.talk` in `talk/` (until 2026-12-30 `local.talk`), title "Talk", with its own switch: contacts in the sidebar, a
private conversation with each, and voice calls.

**Decided on 2026-12-29 by the owner:** Pi's sign-in says whose device it is. Whoever sets out to change Pi's store, its files or
Talk's code is not kept out; the README says so. "New devices", "What it protects, and what not" and "Keys" are written for that.

## Intent

The owner builds in Pi Roam together with another developer ("she develops in Roam with me and we need to do it together. Figma
designers use figma talk not whatsapp to talk"). Talking belongs where the work is. Pi has roles, sharing and a chat mode inside an agent chat, but no contacts, no conversation between two people, and no voice. What people say in
chat mode goes to the agent and its model with the next message; Talk is what the agent does not get.

## Goals

- People the owner works with stand in the sidebar, whether or not they are in any agent chat.
- Bringing one into an agent chat is a drag and a confirmation.
- Messages and calls that agents, model providers, backups and Radius get only sealed.
- A call that goes on while both move around Pi, from a conversation or from a shared agent chat.

## Must never happen

- An agent reads a conversation, through a tool, or by looking in Pi's store or a backup.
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
  contact: they can remove it. Two people have one conversation, whoever adds the other second.
- **The + lists** the people already on this Pi, then **Invite someone new**: a name, and a link to send, good for one person
  and seven days. The link opens that one conversation and nothing else on the Pi. Until the person opens it the contact says
  "Invited", and the conversation offers the link again, or a new one once it ran out or the inviter used it up by opening it.
- **A contact sees** the owner under their own Contacts, that one conversation, and the agent chats shared with them.
  Contacts don't see each other in Talk. In an agent chat shared with several, they see each other as in Pi today. With no
  chat shared, opening the Pi opens the conversation, not a start screen they can't use.
- **A contact's ⋯ menu** (owner): Call, Share a chat… (Invite link… while invited), Remove contact….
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
- **Here now** in the header while the other has this Pi open on a device that counts, so one knows whether a call will ring.
- Days are divided, times shown as in Pi's transcript. Older messages load on scrolling up.

### New devices

A device is one browser at one address of the Pi, or the Mac app. A person has one list of them, for all their conversations.

- **A contact is expected to have a Radius account,** which is how Pi knows them again on another device; on a Pi with its own
  address, Pi's **Sign in another device** does the same. The invite's popup and the contact's first page say so. Someone without
  one can join too, but is known only by the browser they joined in: once that is lost, the owner removes them and invites them
  again, and their old messages are gone.
- **A contact's new device, and the owner's through the account:** nothing to press. Both see a line in the conversation, at its
  time: "Kim is on a new device: Chrome on Windows". The time is when it first counted: for a browser that waited, when it was
  allowed or taken into use. The line stays after its sign-in ended. Not for a person's first device, nor for one that counted before
  the conversation was made.
- **What a new device reads:** what is new at once; the old messages as soon as a device of either of the two that has the key
  opens Pi. Until then each says it can't be read here yet, and stays unread.
- **The owner's browser opened with a link waits.** Any program on the Pi's machine can make such a link. In place of the messages, and of
  Add contact, it says so, with **Ask my other devices**; the owner's devices that count then show **Allow** and **Not me** in the
  sidebar. Once allowed it stays so; refused, it may ask again. The owner's **Sign in another device** link is taken for the same,
  since a browser the machine's link opened can make one.
- **Only a person's very first browser comes in by itself** however it was opened, and only as they add a contact on it. One that merely
  opens Pi or a conversation with a link waits: another owner can add someone who never used Talk, and an agent's browser would else be
  that person's first. One opened with a link when there were others waits, whatever becomes of those, refused or not, reloaded or not.
- **While none of the owner's devices counts** there is nobody to ask. The waiting browser says that, with **Use this browser**: a press
  there lets it in, and the server takes it only while none counts. Signed in with Radius it counts without a press. A program signed in
  as the owner by such a link could end the sign-ins of all devices and press the button: it sets out to, and is not kept out. The
  owner is then signed out everywhere, and the new device is named in the conversations.
- **At most 50 devices of a person count.** The next is refused, and says which sign-ins to look at.
- **A lost device:** its sign-in is ended in Pi (Your settings → Sign-ins and security → Sign-ins). It gets nothing written afterwards.
- **No device with the key left on either side:** the old messages are gone.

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
| Agents (tools, a look in Pi's store and files) and model providers | Get only what they cannot read | Cannot hear them |
| Backups, Radius, Cloudflare | Cannot read them | Cannot hear them |
| Another owner of the same Pi | Sees that the conversation exists, not what is in it | Cannot hear them |
| **Whoever sets out to change Pi's store, its files or Talk's code:** an agent, an installed plugin, this Pi's owner | **Not protected** | **Not protected** |
| **A program that takes over the browser** or its stored profile on someone's computer | **Not protected** | **Not protected** |

A browser opened with a link is signed in as the owner. While it waits it gets no key, but a program there can end the owner's other
sign-ins and press **Use this browser** ("New devices"), take an invite link before the person opens it, or delete a conversation. Whoever opens an invite link
first is the contact. It cannot join a conversation that has its two people.

Pi's server still knows who talks to whom, when, how much, the devices' names, and who is on a call, and could leave out, delay or
reorder messages. Browsers ask Cloudflare's
free address service (STUN) for their own address when a call starts, so Cloudflare sees that address, and the people on a call
see each other's. The README says all of this in these words, and that the design has had no outside audit. Messages typed inside
an agent chat reach the agent as before; the call's bar and the conversation never suggest otherwise.

There is no fresh key per message (what Signal does): a device that comes later must read the old messages, which is what the owner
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

- Each device makes one pair (P-256) with the browser's own cryptography, not extractable, kept in IndexedDB. Not X25519: WebKit (Safari
  and Pi's Mac app) gives back nothing for such a pair it stored. A browser that keeps nothing says so.
- **Whose device it is** the server takes from Pi's sign-ins, never from a caller. A device counts while its sign-in is there and
  that sign-in is one through the account, or the device was allowed: it came as the person's very first and to add a contact, one
  that counts allowed it, or its own press did while none counted. A sign-in counts as the account's unless it came by the machine's link, or by a device link of the
  Pi's owner; a device whose sign-in Pi doesn't know any more keeps what it was judged by. A device that comes for the first
  time, or back with another sign-in, shows that it has the key it names: it opens a secret the server sealed for that key.
- A conversation has keys 1, 2, 3 …, each 256 random bits, sealed for every device that counts of both people (HPKE, RFC 9180,
  written on the browser's cryptography and tested with the RFC's published vectors). A message or screenshot is encrypted with one
  (AES-256-GCM), bound to its conversation, key number and id, a message also to which of the two says it. One that doesn't open is
  shown as broken.
- **A new device:** the open pages of both people seal the keys they have for it, also with the conversation not on screen.
- **A sign-in that ended:** the next message goes under a new key, sealed for those that count then. The server takes no message under
  a key that is not the newest, or that a device which doesn't count has. A key is made only when something is sent.
- **Calls** use WebRTC, which encrypts between the browsers. In a conversation the connection messages, with each side's fingerprint,
  are encrypted with its key. In an agent chat's call who someone is, is Pi's word.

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
