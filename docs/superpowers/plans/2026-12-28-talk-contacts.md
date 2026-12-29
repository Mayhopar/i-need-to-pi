# Talk, part 1: contacts, conversations, devices, sharing: plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. The owner approved the design and asked for it
> to be built: native execution, one review of the branch at the end.

**Goal:** contacts in the sidebar, an encrypted conversation with each, new devices let in by the owner, and a contact dragged
onto an agent chat to share it. Calls are parts 2 and 3, with plans of their own.

**Architecture:** the server keeps only what is sealed or signed and says who may read it. `crypto.ts` and `devices.ts` are plain
functions on the browser's cryptography; `line.ts` is a device's side of a conversation (which key, who is let in, reading and
writing), written against an interface, so it runs in a page and in node's tests against a real server. The page draws it.

**Tech stack:** Pi Roam plugin (TypeScript, React, Elanor), WebCrypto, node's test runner, Pi's test server and headless Chromium.

**Spec:** `docs/superpowers/specs/2026-12-27-talk-design.md`

## Global constraints

- `@earendil-works/pi-roam` ^1.10.0; no package added. Tabs, 120 columns, the repo's comment style, English texts.
- Built in the worktree `../i-need-to-pi-talk` on the branch `talk`: the owner's Pi runs from the main checkout.
- `crypto.ts`, `devices.ts`, `words.ts`, `line.ts` import no Pi at run time, so their tests run on any Node.
- No plaintext, private key, recovery code or invite link in an error, a log, or anything sent to the server.
- Every tick of the conversation's thing: `for: "people"`, `atLeast: admin`; its `placeAtLeast` admin; its name "Conversation".
- A message from a page above 1 MiB closes its link: a text is at most 20,000 characters, a picture (10 MB at most) goes by route.
- Words the design fixes are used as it writes them.

Checks, in the worktree: `T="node --disable-warning=ExperimentalWarning --import @earendil-works/pi-roam/v1/testing/register --test"`;
typescript 7.1.1-rc, biome 2.3.5; `npx pi-roam plugin check talk`.

## Review focus

- Two pages make the conversation's first key at once: one wins, the other's message is still readable by both (task 3).
- A row swapped on the server (a device, a sealed key, a message, another conversation's box): nothing is encrypted to it and the
  page says what could not be checked; never a crash or an empty screen (tasks 1, 2, 3).
- Someone with a role in one shared chat, or another owner, asks for a conversation that is not theirs: refused, no name (task 3).
- The browser's stored keys are gone, or it refuses to store any (private window): it waits as a new device, or says so (tasks 3, 4).
- A drop is let go on a chat already shared with that person, on a pinned chat, on a project, or outside the sidebar (task 5).

### Task 1: sealing and signing — `talk/crypto.ts`, `talk/test/crypto.test.ts`

**Produces** (all bytes `Uint8Array`, all text on the wire base64url):

- `seal(to: Uint8Array, info: Uint8Array, plain: Uint8Array): Promise<Uint8Array>`, `open(own: CryptoKeyPair, info, box): Promise<Uint8Array>`:
  HPKE base mode, DHKEM(X25519, HKDF-SHA256), HKDF-SHA256, AES-256-GCM, one message; box = enc ‖ ct.
- `type Keys = { sign: CryptoKeyPair; seal: CryptoKeyPair }`, `newKeys(): Promise<Keys>` (not extractable),
  `type Card = { sign: string; seal: string }`, `cardOf(keys): Promise<Card>`, `deviceId(card): Promise<string>` (SHA-256 of both, 22 characters).
- `signed(keys, statement: string): Promise<string>`, `checked(card, statement, signature): Promise<boolean>` (malformed: `false`).
- `encrypt(key: Uint8Array, about: string, plain: Uint8Array): Promise<Uint8Array>` (nonce ‖ ct, `about` authenticated), `decrypt(...)`.
- `newCode(): string` (128 bits, Crockford base32 in groups of four), `keysOfCode(code: string): Promise<Keys | undefined>` (case,
  spaces, dashes, I/L/O forgiven), `digits(a: Card, b: Card): Promise<string>` (five groups of five, the same in either order).

- [ ] Tests: RFC 9180's published vector for this suite opens to its plaintext; a box for another key, another `info` or with one bit
  changed is refused; a signature over other words is `false`; a code typed in lower case without dashes gives the same card; 27 of
  26 letters, or none, gives `undefined`; `digits` matches `/^(\d{5} ){4}\d{5}$/` and changes with either card.
- [ ] Implement, tests pass on plain `node --test`, commit `feat(talk): sealing and signing with what the browser has`.

### Task 2: whose device it is — `talk/devices.ts`, `talk/words.ts`, tests

**Produces:**

- `type Device = { id, card, name, kind: "browser" | "code", at, by?: string, signature?: string, gone?: { by, signature } }`.
- `letIn(list: string, device): string`, `takenOut(list: string, device): string`: the statements signed (list `host:<person>` or `in:<thing>`).
- `hostDevices(person, devices, root: string | undefined): Promise<Standing>` and `guestDevices(thing, devices, host: Standing, first: string | undefined)`,
  `Standing = { in: Device[]; waiting: Device[]; out: Device[]; root: string | undefined; broken: boolean }`. The host's chain starts at `root`
  (or, not known yet, at the oldest that names no `by`); a device counts only by a signature of one already in; taken out wins. The guest's
  oldest counts without a signature only while none of theirs is signed and `first` is unknown or it. `broken`: the known root is not there.
- `words.ts`: `TEXT_MAX = 20_000`; `partsOf(text): ({ text } | { code, block } | { chat: WorkspaceId, href })[]` (fences, inline code, this
  Pi's own links); `forPi(name, text): string`.

- [ ] Tests: a chain of three; one signed by a stranger, by one taken out before, or for another list waits; a code's device lets in; the
  guest's second waits though older rows were deleted, once `first` is known; `partsOf` with an unclosed fence, a link to another site,
  a link inside code.
- [ ] Implement, commit `feat(talk): whose device it is, and a message's words`.

### Task 3: the server and a device's side — `talk/{plugin.json,plugin,own,store,server,pictures.server,messages,line}.ts`, `talk/test/e2e.test.ts`

**Produces:**

- `ConversationKind` (`local.talk.conversation`, no `make`, member `join()` behind the tick `open`), `Contacts` (remote, one per Pi, any
  signed-in person, never a worker): state `me: { person, name, owner }`, `rows: Contact[]`, `own: Device[]`;
  `Contact = { thing, host: boolean, name, person?: PersonId, here, unread, waiting, at }`;
  methods for an owner `add({ person } | { invite: name }) → { thing, url? }`, `link({ thing }) → { url }`,
  `remove({ thing, chats })`; for anyone `enter({ device, code?, signature })` (the host's list), `let({ device, by, signature })`,
  `takeOut(…)`, `startOver({ device })`.
- `Conversation` (remote, `{ thing }`, its two people only): state `about: { host, guest, names }`, `devices: { host, guest }`, `keys: SealedKey[]`,
  `last: number`; methods `enter`, `let`, `takeOut`, `putKey({ n, boxes })` (refused where `n` exists), `putBoxes({ boxes })`,
  `send({ id, n, device, body, signature, pictures })`, `page({ before? }) → { rows, more }` (50), `seen({ seq })`, `address({ picture, write })`;
  event `said`. `SealedKey = { n, device, box, by, signature }`.
- `openLine(conversation, contacts, vault: Vault, own): Line` with state `kind: "waiting" | "ready" | "alone" | "unsupported"`, `messages`,
  `send(text, pictures)`, `older()`, `allow(device)`, `refuse(device)`; `Vault = { keys(): Promise<Keys>, known(k), learn(k, v) }`.
- Pictures: `PUT` and `GET` under `talkPlugin.route("picture")`, at an address good once; kept in pieces beside the messages.

- [ ] Tests on the server with two people and `line.ts` on both sides: add by link, join, both write and read; what the store holds
  contains neither text; a second key 1 is refused and both still read; the guest's second device waits, reads nothing, and reads all
  after Allow; the owner's second is let in by the first, a third by the code; taken out: the next message is not opened by it;
  a person with a role in a chat, another owner, and a session's worker are refused; a message with another's signature reads
  "could not be checked"; a picture of 9 MB there and back, one of 11 MB refused; remove takes the rows, the pictures and the role in
  the chats named; the invite used up by its maker gives a new link.
- [ ] Implement, commit `feat(talk): conversations the server can't read`.

### Task 4: the sidebar and a conversation — `talk/{web,contacts,add,conversation,devices,vault,icons}.tsx`, `talk/talk.module.css`, `talk/test/page.test.ts`

- `vault.ts` keeps the pairs in IndexedDB (`local.talk`), one per address of the Pi. The rail section (`order: 70`) and the door's hidden row
  as the design says; the view `local.talk.conversation.view`, area `main`.
- [ ] Page tests, desktop and phone, two browsers' worth of people: + asks for the recovery code once, then gives a link; the contact shows
  "Invited"; after joining both see each other and a sent message without a reload; the dot, gone once read; a code block, a pasted
  picture; "Kim is on a new device" with Allow and Not them; a guest with no chat lands in the conversation; no error on the page.
- [ ] Implement, commit `feat(talk): contacts in the sidebar and a conversation with each`.

### Task 5: into an agent chat, and out — `talk/{share,drag,send}.tsx`, page tests

- [ ] Tests: a contact dragged onto a chat gets a frame and the popup with their name, Take part chosen, nothing shared before Share; Share
  gives the role and they see the chat; the same on a pinned chat; someone in it already shows their role and Save; a project and the
  outside take no drop; Share a chat… does the same without a mouse; a chat's link in a message says its name, or that it is not shared, with
  Share with …; Send to Pi… sends the edited text alone, as the person.
- [ ] Implement, commit `feat(talk): a contact dragged onto a chat shares it`.

### Task 6: words and the bundle — `talk/README.md`, `talk/CHANGELOG.md`, `README.md`, `package.json`'s list, `THIRD-PARTY-NOTICES.md`

- [ ] The README says what Talk protects and what not, in the design's words. No version number and no release: that waits for the calls and a
  real call. The whole suite, types, biome, `plugin check`; screenshots looked at; then the review of the branch.
