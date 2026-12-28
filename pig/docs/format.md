# Writing a design for Pig

A design is one file, `designs/<name>.html`, in the folder the chat works in. It is a fragment of HTML that Pig reads strictly:
what is not on this page is refused, with the line and column. After each write, call `check` with the file, and fix what it says.

People edit the same file on the canvas while you work. Read it right before you change it, and change it with exact
replacements, not by writing it whole.

## Boards and layers

Every element at the top level is a board, side by side. Use `<div>` for frames and boxes, `<span>` for text, and nothing else.
Every tag is closed. Give layers a `title`: people see it in the list of layers.

```html
<div title="Pricing" style="width:640px;height:400px;padding:40px;display:flex;flex-direction:column;gap:24px;background-color:#f5f7fb;color:#17243b">
  <span title="Headline" style="font-size:32px;font-weight:700">Simple pricing</span>
  <div title="Plans" style="display:flex;gap:16px">
    <div title="Pro" style="flex:1;padding:24px;display:flex;flex-direction:column;gap:12px;background-color:white;border-radius:12px;box-shadow:0px 8px 24px 0px #00000020">
      <span style="font-size:14px;color:#66748a">Pro</span>
      <span style="font-size:28px;font-weight:700">€12</span>
      <div title="Button" style="padding:12px;display:flex;justify-content:center;background-color:#245bdd;border-radius:8px;color:white"><span style="font-size:14px;font-weight:600">Go Pro</span></div>
    </div>
  </div>
</div>
```

- Attributes: `id` (unique), `title`, `hidden`, `inert`, `style`, and `x` and `y` on a board alone (its place on the canvas, numbers without a
  unit; without them boards stand in a row).
- A board has a `width` and a `height` in pixels.
- In text write `&lt;` and `&amp;`, and every other character as itself: ©, →, é.
- Comments `<!-- … -->` are kept. Leave those that start with `artboard-` as they are: they are Pig's own.

## Styles

Inline only, each property once, lengths in `px`.

| For | Properties and values |
| --- | --- |
| Size | `width`, `height`, `min-…`, `max-…`: `120px`, `50%`, `auto`, `fit-content`; `box-sizing`, `overflow` |
| Layout | `display`: `flex`, `inline-flex`, `block`, `inline`, `inline-block`, `none`; `flex-direction`, `flex-wrap`, `align-items`, `justify-content`, `gap`, `flex`, `align-self` |
| Space | `padding`, `margin` and their sides |
| Place | `position`: `relative`, `absolute`; `left`, `top`, `right`, `bottom`; `rotate:15deg` |
| Color | `color`, `background-color`, `border-color`: hex (`#245bdd`, with alpha `#245bdd80`), `transparent`, `white`, `black`, `red`, `green`, `blue`, `gray` |
| Border | `border:1px solid #e3e8f0`, `border-width`, `border-style`, `border-radius` (pixels) |
| Text | `font-family`, `font-size`, `font-weight` (`400`, `bold`; hundreds only), `font-style`, `line-height` (`1.5` or `24px`), `letter-spacing`, `text-align`, `text-decoration`, `white-space` |
| Effects | `opacity`, `box-shadow:0px 4px 12px 0px #00000040` (`inset` first), `text-shadow`, `filter:blur(4px)`, `backdrop-filter:blur(8px)` |

There is no `border-top` and no other single side of a border: draw a line as a box 1px high.

## Instead of what you may be used to

| Refused | Write |
| --- | --- |
| `<button>`, `<input>`, `<p>`, `<h1>`, `<a>`, `<ul>` | a `<div>` with a `<span>` in it, styled to look like one |
| `<img>` | a box with a picture as its fill (below) |
| `<svg>`, an icon font | a character such as ✓ or → in a `<span>`, or a picture |
| `class`, `<style>` rules for classes | inline `style` on each layer, or a component (below) |
| `display:grid` | rows and columns of `flex` |
| `rgba(0,0,0,.5)`, `hsl()`, color names such as `orange` | hex with alpha: `#00000080` |
| gradients | one color |
| `rem`, `em`, `vh`, `calc()` | `px`, or `%` for a size |
| `border-radius:50%` | half the size in `px` |
| `background:…` | `background-color:…` |
| `<html>`, `<head>`, `<body>`, `<script>`, links | nothing: only the boards |

```html refused
<div title="Card" class="card" style="padding:1rem;background:linear-gradient(#fff,#eee)"><button>Buy</button></div>
```

## Pictures

A picture is the fill of a box, held in the file itself: PNG, JPEG, GIF or WebP as base64, never an address. `background-size` is `cover` or `contain`,
`background-position` is `center`. Make it small first: a design can't be larger than 8 MB.

```html
<div title="Photo" style="width:120px;height:80px;border-radius:8px;background-size:cover;background-position:center;background-image:url(data:image/gif;base64,R0lGODlhAQABAIAAACRb3QAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==)"></div>
```

## Variables

A `<style>` at the top level holds values used by name. Names are lowercase with dashes; a value is a hex color, pixels, a quoted text,
`true` or `false`. `:root` has every variable; a theme changes some of them for the board or frame that has it.

```html
<style>
:root{--brand:#245bdd;--ink:#17243b;--page:#ffffff}
[theme="dark"]{--brand:#89aaff;--ink:#eef2fb;--page:#17243b}
</style>
<div title="Light" style="width:240px;height:120px;padding:24px;background-color:var(--page);color:var(--ink)"><span>Hello</span></div>
<div title="Dark" theme="dark" style="width:240px;height:120px;padding:24px;background-color:var(--page);color:var(--ink)"><span>Hello</span></div>
```

A variable is a whole value, of a color (`color`, `background-color`, `border-color`) or of a length (sizes, `padding`, `gap`, `border-radius`,
`font-size` and the like, not `line-height`). It can’t be a part of one: for a border write three properties.

```html refused
<style>:root{--line:#e3e8f0}</style><div style="width:80px;height:80px;border:1px solid var(--line)"></div>
```

```html
<style>:root{--line:#e3e8f0}</style><div style="width:80px;height:80px;border-width:1px;border-style:solid;border-color:var(--line)"></div>
```

A name's first word is its group when it has more than one: `--space-gap` belongs to `space`, and only `[theme-space="tight"]` changes it.

## Components

A `<template>` at the top level is a component, with exactly one element in it. `<ui-use>` places a copy: always closed, always empty. Changing the
template changes every copy. `slot` names a text a copy may set, `toggle` a layer it may show or hide.

```html
<template id="button"><div style="padding:12px 20px;display:flex;gap:8px;background-color:#245bdd;border-radius:8px;color:white"><span toggle="icon">✓</span><span slot="label" style="font-weight:600">Buy</span></div></template>
<div title="Buttons" style="width:320px;height:120px;padding:24px;display:flex;align-items:flex-start;gap:12px">
  <ui-use component="button" title="Pay" label="Pay €12"></ui-use>
  <ui-use component="button" title="Later" label="Not now" icon="false"></ui-use>
</div>
```

A component's variants are templates with the same extra attributes and other values: `<template id="button" size="small">` first, then
`<template of="button" size="large">`. A copy picks one with `size="large"`.

```html
<template id="tag" tone="quiet"><span style="padding:4px 8px;background-color:#e3e8f0;border-radius:6px">Draft</span></template>
<template of="tag" tone="loud"><span style="padding:4px 8px;background-color:#245bdd;border-radius:6px;color:white">Live</span></template>
<div title="Tags" style="width:200px;height:80px;padding:24px;display:flex;gap:8px"><ui-use component="tag"></ui-use><ui-use component="tag" tone="loud"></ui-use></div>
```
