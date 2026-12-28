# Plain

A design tool beside a chat in [Pi Roam](https://github.com/earendil-works/pi): draw screens on a canvas, in files you and your agent both edit.

![A pricing page in Plain beside a chat: layers on the left, the board, and the selected card's properties](../docs/plain.png)

Open it from the **Apps** list (the button at the top right of the window), where its pin keeps a Plain button in the top bar. Without Framelift it is under **+** above the chat.

- **The list** shows the designs of the folder the chat works in: the `.html` files in its `designs/` folder, the last changed first. A design your agent makes appears by itself.
- **New design** asks for a name and opens an empty board.
- **Press a design** to open it, with all of [plain](https://github.com/forktheseguys/plain)'s tools: boards, boxes, text, auto layout, components, variables, effects and guides. **Done** goes back to the list.
- **There is no Save.** Every change is in the file as you make it.
- **Your agent's changes** appear on your canvas while you have the design open. Each is one step of Undo, and undoing it puts the file back too. While you type, drag or have a dialog open they wait, and then come as one step.
- **You both changed it at the same moment?** The agent's version shows, a line says so, and yours is one Undo away.

Ask for a design in the chat: "draw a pricing page in Plain". When it is right, ask the agent to build it: it can read the file.

## When something is wrong

A line above the canvas says so.

- **This file has a mistake:** someone wrote something plain can't read. The canvas keeps the last good version, and nothing is saved until the file is mended or you press **Use this version**.
- **This design's file is gone:** press **Put it back** to write what is on the canvas.
- **Your last changes aren't saved yet:** Pi can't be reached. They are saved once it can. If you close the panel before that, your changes are there when you open the design again in the same browser.
- **Larger than 8 MB:** pictures you paste are kept in the design itself. Use fewer or smaller ones.

## Agents

Agents write designs with the file tools they have. What a design may hold is on one page, [the rules](docs/format.md), which they read through Pi's docs tool: most ordinary HTML is refused. They get one tool, `forktheseguys__pig__tools__check`, which says whether a design opens in Plain, or what is wrong and where. Its switch is under Settings → Agent tools → Plain.

## Good to know

- **Ordinary web pages don't open.** Ask the agent to redraw one as a design.
- Pressing a design's file name in a chat opens Pi's own view of the file, not Plain.
- Rename and delete designs in Finder, or ask the agent.
- Undo goes back to when you opened the design. After a reload the file is there, and the steps are not.
- The editor has Pi's colors, dark or light, and changes with your theme. The designs themselves don't.
- You need **Use** of the machine the chat works on: the panel writes files there. It touches the designs in `designs/` and nothing else, and goes through no links: a `designs` folder that is a link to another one isn't opened.
- A design runs nothing: plain refuses scripts and links. The editor itself loads nothing from elsewhere.
- Turn the plugin off and your designs stay where they are.

## How it works

`vendor/` holds plain's own script and styles, unchanged; `vendor/FROM` says which commit. `look.css` puts Pi's colors in the place of plain's. To bring in a newer plain, copy `main.js`, `style.css` and `LICENSE` there and run the tests.

## License

[MIT](../LICENSE). plain is [MIT](vendor/LICENSE) too.
