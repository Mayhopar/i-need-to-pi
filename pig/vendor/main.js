(function () {
  'use strict'

  /* ── source/patches ── */

  function patch(before, edits) {
    let cursor = 0,
      previous = -1,
      result = ''
    for (const { start, end, text } of [...edits].sort((a, b) => a.start - b.start)) {
      if (
        !Number.isInteger(start) ||
        !Number.isInteger(end) ||
        start < cursor ||
        end < start ||
        end > before.length ||
        start === previous ||
        typeof text !== 'string'
      )
        throw Error('Invalid or overlapping ranges')
      result += before.slice(cursor, start) + text
      previous = start
      cursor = end
    }
    return result + before.slice(cursor)
  }
  const escapeText = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const escapeAttribute = s => escapeText(s).replaceAll('"', '&quot;').replaceAll("'", '&#39;')
  const replaceAllSource = (source, text) => ({
    start: 0,
    end: source.length,
    text,
  })

  function insertAt(start, text) {
    return { start, end: start, text }
  }
  // The whole source of an element.
  function range({ node }, text = '') {
    const { startOffset: start, endOffset: end } = node.sourceCodeLocation
    return { start, end, text }
  }
  function attribute(item, key, value) {
    if (!('tagName' in item.node)) throw Error('Expected element')
    const tag = item.node.sourceCodeLocation.startTag
    const old = item.node.sourceCodeLocation.attrs?.[key]
    const text = value === null ? '' : key + '="' + escapeAttribute(value) + '"'
    return old
      ? { start: old.startOffset, end: old.endOffset, text }
      : insertAt(tag.endOffset - 1, text ? ' ' + text : '')
  }
  function stylePatch(item, property, value) {
    const declaration = item.styles.find(d => d.property === property)
    if (declaration) return { start: declaration.start, end: declaration.end, text: value }
    const addition = property + ':' + value
    const css =
      'attrs' in item.node ? item.node.attrs.find(a => a.name === 'style')?.value : undefined
    if (css === undefined) return attribute(item, 'style', addition)
    if (item.styleEnd === undefined) throw Error('Ambiguous style offsets')
    const separator = item.styles.length && !css.trimEnd().endsWith(';') ? ';' : ''
    return insertAt(item.styleEnd, separator + addition)
  }

  /* ── source/parse ── */

  const kids = node => ('tagName' in node ? node.childNodes : [])

  // Where the pixels of an embedded picture stand in a text. They are most of
  // a file and say nothing about its layers, so nothing reads them twice.
  // One edit asks for the same file several times.
  const recent = []
  function pictures(text) {
    const known = recent.find(r => r.text === text)
    if (known) return known.cuts
    // The same picture is one string in memory, however many texts hold it.
    const share = own => {
      for (const { cuts } of recent) for (const c of cuts) if (c.pixels === own) return c.pixels
      return own
    }
    const cuts = [],
      end = /[^A-Za-z0-9+/]/g
    for (const head of text.matchAll(/url\(data:image\/\w+;base64,/g)) {
      // One long repeat in the pattern would overflow the browser's own stack.
      const from = (end.lastIndex = head.index + head[0].length),
        to = end.exec(text)?.index ?? text.length
      if (to - from > 99) cuts.push({ from, to, pixels: share(text.slice(from, to)) })
    }
    if (cuts.length && recent.unshift({ text, cuts }) > 3) recent.pop()
    return cuts
  }
  // The text with `mark` in place of each picture's pixels. `full` turns an
  // offset in it back into one in the whole text.
  function shorten(text, cuts, mark) {
    const parts = [],
      missing = []
    let cursor = 0,
      length = 0
    for (const { from, to } of cuts) {
      parts.push(text.slice(cursor, from))
      length += from - cursor + mark.length
      missing.push([length, to - length])
      cursor = to
    }
    parts.push(text.slice(cursor))
    // A join copies. Slices added up would hold on to the whole text.
    return {
      lean: parts.join(mark),
      full: offset => offset + (missing.findLast(([after]) => after <= offset)?.[1] ?? 0),
    }
  }

  // Stands for a picture in a file of the undo history: a private character.
  // A file that holds one itself is kept as it is.
  const stand = '\uE000'

  // A file as the undo history keeps it: its pictures are shared, not copied.
  function pack(html) {
    const cuts = html.includes(stand) ? [] : pictures(html)
    return [shorten(html, cuts, stand).lean, cuts.map(c => c.pixels)]
  }
  function unpack([lean, pixels]) {
    let next = 0
    return pixels.length ? lean.replaceAll(stand, () => pixels[next++]) : lean
  }

  // Characters HTML forbids: controls, halves of a pair, and those Unicode
  // keeps out of texts.
  const forbidden = /[\0-\x08\x0b\x0e-\x1f\x7f-\x9f\p{Cs}\p{NChar}]/u
  // Four names are known here. For the others the browser is asked, so no list ships.
  const parseNames = new Map([
    ['&amp;', '&'],
    ['&lt;', '<'],
    ['&gt;', '>'],
    ['&quot;', '"'],
  ])
  function named(text) {
    let value = parseNames.get(text)
    if (value === undefined) {
      const area = document.createElement('textarea')
      area.innerHTML = text
      parseNames.set(text, (value = area.value))
    }
    return value
  }
  const newlines = raw => raw.replaceAll('\r\n', '\n').replaceAll('\r', '\n')
  function decode(raw, inText, fail) {
    if (!raw.includes('&')) return newlines(raw)
    // In one pass, or a CR would swallow the LF of a &#10; after it. The digits
    // are bounded by the range of a double.
    return raw.replace(
      /\r\n?|&(?:#(?:x([\da-f]{1,255});|(\d{1,308});)?|[\da-z]+(;?))/gi,
      (all, hex, decimal, end, at) => {
        if (all[0] === '\r') return '\n'
        if (end === undefined) {
          const code = hex ? parseInt(hex, 16) : Number(decimal),
            char = code <= 0x10ffff ? String.fromCodePoint(code) : '\0'
          if (char !== '\r' && !forbidden.test(char)) return char
        } else {
          // An old name such as &copy also counts without its semicolon, and at
          // the start of a longer word: of &copyx; the browser leaves "x;".
          const value = named(all),
            whole = value.length < 2 || !value.endsWith(';')
          if (end && whole) return value
          // In a value it is then text, unless it stands there alone.
          if (
            inText ? !end && value === all : end || value.length > 1 || raw[at + all.length] === '='
          )
            return all
        }
        return fail(at, at + all.length)
      },
    )
  }

  // The strict part of HTML a file is written in, read in one pass. Nothing is
  // repaired: what is not known here is rejected, with its range. The mark of
  // the encoding at the start is no node.
  function fragment(
    html,
    fail = message => {
      throw Error(message)
    },
  ) {
    const { lean, full } = shorten(html, pictures(html), ''),
      wrong = lean.search(forbidden)
    if (wrong >= 0) fail('Forbidden character', full(wrong), full(wrong) + 1)
    const roots = [],
      open = []
    let at = html.startsWith('\uFEFF') ? 1 : 0
    // Matches where the reader stands, and moves it on.
    const take = pattern => {
      pattern.lastIndex = at
      const match = pattern.exec(html)
      if (match) at = pattern.lastIndex
      return match
    }
    const text = (start, end, inText) =>
      decode(html.slice(start, end), inText, (from, to) =>
        fail('Invalid character reference', start + from, start + to),
      )
    while (at < html.length) {
      const start = at,
        parent = open.at(-1),
        nodes = parent?.childNodes ?? roots,
        raw = parent?.tagName === 'style'
      const reject = (message = 'Unexpected markup') =>
        fail(message, start, html.indexOf('>', start) + 1 || html.length)
      if (html[at] !== '<') {
        at = html.indexOf('<', at)
        if (at < 0) at = html.length
        nodes.push({
          value: raw ? newlines(html.slice(start, at)) : text(start, at, true),
          sourceCodeLocation: { startOffset: start, endOffset: at },
        })
      } else if (html[at + 1] === '/') {
        const tag = take(/<\/([a-z][a-z\d-]*)[ \t\n\r\f]*>/iy)
        if (!parent || tag?.[1].toLowerCase() !== parent.tagName)
          return reject('Unexpected end tag')
        const place = parent.sourceCodeLocation
        place.endTag = { startOffset: start, endOffset: at }
        place.endOffset = at
        open.pop()
      } else if (raw) reject()
      else if (html.startsWith('<!--', at)) {
        const end = html.indexOf('-->', at + 4),
          data = html.slice(at + 4, end)
        if (end < 0 || /^-?>|<!--|<!-$|--!>/.test(data)) reject('Invalid comment')
        at = end + 3
        nodes.push({
          data: newlines(data),
          sourceCodeLocation: { startOffset: start, endOffset: at },
        })
      } else {
        const tag = take(/<([a-z][a-z\d-]*)/iy)
        if (!tag) return reject()
        const places = Object.create(null)
        const node = { tagName: tag[1].toLowerCase(), attrs: [], childNodes: [] }
        for (
          let match;
          (match = take(/[ \t\n\r\f]+([a-z][a-z\d-]*)([ \t\n\r\f]*=[ \t\n\r\f]*)?/iy));
        ) {
          const name = match[1].toLowerCase(),
            from = at - match[0].trimStart().length
          let value = ''
          if (match[2]) {
            const quote = /["']/.test(html[at]) ? html[at++] : '',
              first = at
            // No repeat in a pattern: a picture would overflow the browser's own stack.
            const stop = /[ \t\n\r\f>"'<=`]/g
            stop.lastIndex = at
            at = quote ? html.indexOf(quote, at) : (stop.exec(html)?.index ?? -1)
            if (at < first || (at === first && !quote)) reject()
            value = text(first, at, false)
            if (quote) at++
          }
          if (name in places) fail('duplicate-attribute', from, at)
          places[name] = { startOffset: from, endOffset: at }
          node.attrs.push({ name, value })
        }
        if (!take(/[ \t\n\r\f]*>/y)) reject()
        const startTag = { startOffset: start, endOffset: at }
        node.sourceCodeLocation = { ...startTag, startTag, attrs: places }
        nodes.push(node)
        open.push(node)
      }
    }
    const last = open.at(-1)?.sourceCodeLocation
    if (last) fail('Missing end tag', last.startOffset, last.endOffset)
    return roots
  }

  const space = ' \t\n\r\f'
  // Past whitespace and comments. Between token rules a comment that starts with
  // ! is no gap: `strict` stops at it.
  function skip(css, at, strict = false) {
    for (;;) {
      if (css.startsWith('/*', at) && !(strict && css[at + 2] === '!')) {
        const end = css.indexOf('*/', at + 2)
        at = end < 0 ? css.length : end + 2
      } else if (space.includes(css[at])) at++
      else return at
    }
  }
  // Where the next `stop` stands outside quotes, brackets and comments, or the end.
  // A line break ends a quoted text too early. Only a custom property takes any
  // text, so only there, in `raw` text, the reading goes on behind it.
  function until(css, at, stop, fail, raw) {
    // An url without quotes is one piece up to its bracket, whatever it holds.
    const sign = /["'()[\]{};!]|\/\*|(?<![\w#@-]|[^\0-\x7f])url\((?![ \t\n\r\f]*["'])/gi
    const brackets = '()[]{}',
      open = []
    sign.lastIndex = at
    for (let match; (match = sign.exec(css));) {
      const [own] = match,
        kind = brackets.indexOf(own)
      if (!open.length && own === stop) return match.index
      // No value here is !important.
      if (!open.length && own === '!') return fail()
      if (own === open.at(-1)) open.pop()
      else if (kind % 2 === 0) open.push(brackets[kind + 1])
      else if (kind < 0 && !';!'.includes(own)) {
        const close =
          own === '"' ? /["\n\r\f]/g : own === "'" ? /['\n\r\f]/g : own === '/*' ? /\*\//g : /\)/g
        close.lastIndex = sign.lastIndex
        const end = close.exec(css)
        if (!end || (!raw && space.includes(end[0]))) return fail()
        sign.lastIndex = close.lastIndex
      }
    }
    return open.length ? fail() : css.length
  }
  // The declarations of a style attribute or of one block, with the offsets of
  // the name and of the value. An empty one has no name; the caller judges it.
  function split(css, fail) {
    const pairs = [],
      word = /[\w-]*/y
    for (let at = skip(css, 0), stop; at < css.length; at = skip(css, stop + 1)) {
      word.lastIndex = at
      const name = word.exec(css)[0],
        custom = name.startsWith('--')
      stop = until(css, at, ';', fail, custom)
      let start = at,
        end = stop
      if (at < stop) {
        start = skip(css, at + name.length)
        if (!name || css[start++] !== ':') fail()
        // Whitespace here is part of a custom property's value.
        if (!custom) start = skip(css, start)
        while (end > start && space.includes(css[end - 1])) end--
      }
      pairs.push({ name, value: css.slice(start, end), at, start, end })
    }
    return pairs
  }

  /* ── source/profile ── */

  class Diagnostic extends Error {
    constructor(message, start, end) {
      super(message)
      this.start = start
      this.end = end
    }
    describe(html) {
      const lines = html.slice(0, this.start).split(/\r\n?|\n/)
      return (
        this.message +
        ' · line ' +
        lines.length +
        ', column ' +
        (lines.at(-1).length + 1) +
        ' [' +
        this.start +
        ', ' +
        this.end +
        ')'
      )
    }
  }

  const number = String.raw`(?:\d*\.\d+|\d+)`
  const profilePx = '(?:0|' + number + 'px)'
  const color =
    '(?:#[a-fA-F0-9]{3,4}|#[a-fA-F0-9]{6}|#[a-fA-F0-9]{8}|black|white|transparent|currentColor|red|blue|green|gray)'
  const repeat = (pattern, n) => pattern + '(?: +' + pattern + '){0,' + (n - 1) + '}'
  const rules = new Map()
  function allow(names, pattern) {
    for (const name of names.split(' ')) rules.set(name, new RegExp('^(?:' + pattern + ')$'))
  }
  allow('display', 'block|inline|inline-block|flex|inline-flex|none')
  allow('position', 'static|absolute|relative')
  allow('left right top bottom', 'auto|-?' + profilePx)
  allow(
    'width height min-width min-height flex-basis',
    profilePx + '|auto|fit-content|min-content|max-content|' + number + '%',
  )
  allow(
    'max-width max-height',
    profilePx + '|none|fit-content|min-content|max-content|' + number + '%',
  )
  allow('box-sizing', 'border-box|content-box')
  allow('overflow', 'hidden|visible|clip|auto|scroll')
  allow('flex-direction', 'row|column|row-reverse|column-reverse')
  allow('flex-wrap', 'wrap|nowrap|wrap-reverse')
  allow('flex-grow flex-shrink', number)
  allow(
    'flex',
    'none|auto|initial|' + number + '(?: +' + number + '(?: +(?:' + profilePx + '|auto|0%))?)?',
  )
  allow(
    'align-items align-self justify-content align-content',
    'flex-start|flex-end|start|end|center|stretch|normal',
  )
  allow('align-self', 'auto|flex-start|flex-end|start|end|center|stretch|normal|baseline')
  allow(
    'justify-content align-content',
    'flex-start|flex-end|start|end|center|stretch|normal|space-between|space-around|space-evenly',
  )
  allow('gap', repeat(profilePx, 2))
  allow('row-gap column-gap', profilePx)
  allow('padding border-radius border-width', repeat(profilePx, 4))
  allow('margin', repeat('(?:auto|-?' + profilePx + ')', 4))
  allow('border-style', 'solid|dashed|dotted|none')
  allow('border', 'none|0|' + profilePx + ' +(?:solid|dashed|dotted)(?: +' + color + ')?')
  allow('color background-color border-color', color)
  // A picture is a fill, embedded in the file. Nothing is loaded from elsewhere.
  const image = 'image/(?:png|jpeg|gif|webp)'
  const embedded = new RegExp('^' + image + '$')
  allow('background-image', 'none|url\\(data:' + image + ';base64,[A-Za-z0-9+/]+={0,2}\\)')
  allow('background-size', 'cover|contain')
  allow('background-position', 'center')
  for (const edge of ['top', 'right', 'bottom', 'left']) {
    allow('padding-' + edge, profilePx)
    allow('margin-' + edge, 'auto|-?' + profilePx)
  }
  allow(
    'border-top-left-radius border-top-right-radius border-bottom-left-radius border-bottom-right-radius',
    profilePx,
  )
  const list = pattern => 'none|' + pattern + '(?: *, *' + pattern + ')*'
  const offset = '-?' + profilePx + ' +-?' + profilePx + '(?: +' + profilePx
  allow('box-shadow', list('(?:inset +)?' + offset + '(?: +-?' + profilePx + ')?)? +' + color))
  allow('text-shadow', list(offset + ')? +' + color))
  const blur = 'blur\\(' + profilePx + '\\)'
  const filter = '(?:' + blur + '|drop-shadow\\(' + offset + ')? +' + color + '\\))'
  allow('filter', filter + '(?: +' + filter + ')*')
  allow('backdrop-filter', blur)
  allow('opacity', String.raw`0|1(?:\.0+)?|0?\.\d+`)
  allow('rotate', '-?' + number + 'deg')
  allow('font-size', profilePx)
  const family = `(?:[a-zA-Z][a-zA-Z-]*(?: +[a-zA-Z][a-zA-Z-]*)*|"[a-zA-Z -]+"|'[a-zA-Z -]+')`
  allow('font-family', family + '(?: *, *' + family + ')*')
  allow('font-weight', 'normal|bold|[1-9]00')
  allow('font-style', 'normal|italic')
  allow('line-height', 'normal|' + number + '|' + profilePx)
  allow('letter-spacing', 'normal|-?' + profilePx)
  allow('text-align', 'left|right|center|justify|start|end')
  allow('white-space', 'pre|pre-wrap|normal|nowrap|break-spaces')
  allow('direction', 'ltr|rtl')
  allow('text-decoration', 'none|underline|line-through')

  // What CSS cannot hold stands in a comment of the element: a name with its
  // version, a space and a value of this pattern. All else is a plain comment.
  const notes = new Map()
  const noted = (children, name) =>
    children.flatMap(({ node }) => {
      if (!('data' in node) || !node.data.startsWith(name + ' ')) return []
      const value = node.data.slice(name.length + 1)
      return notes.get(name).test(value) ? [{ node, value }] : []
    })

  function declarations(css, base, extension, cuts = []) {
    const result = []
    const seen = new Set()
    const invalid = () => {
      throw new Diagnostic('Invalid inline style', base, base + css.length)
    }
    if (css.includes('/*')) invalid()
    // One letter is as valid as all the pixels it stands for. The caller knows
    // where they are, so they are not searched for again.
    const { lean, full } = shorten(css, cuts, 'A')
    // CSS skips the mark of the encoding at its start.
    for (const { name: property, value, start, end } of split(
      lean.replace(/^\uFEFF/, ' '),
      invalid,
    )) {
      if (!property) continue
      const core = rules.get(property)?.test(value.replace(/[\t\r\n\f]/g, ' '))
      if (
        seen.has(property) ||
        (core && typeof CSS !== 'undefined' && !CSS.supports(property, value)) ||
        !(core || extension?.(property, value))
      )
        invalid()
      seen.add(property)
      const from = full(start),
        to = full(end)
      result.push({
        property,
        value: css.slice(from, to),
        start: base + from,
        end: base + to,
      })
    }
    return result
  }

  /* ── library/properties ── */

  const identifier = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
  const reserved = new Set([
    'of',
    'props',
    'id',
    'title',
    'style',
    'hidden',
    'inert',
    'component',
    'slot',
    'toggle',
    'swap',
    'theme',
    'bind-text',
    'bind-visible',
    'variant',
    'axes',
  ])
  function fail(item, message) {
    const loc = item.node.sourceCodeLocation
    throw new Diagnostic(message, loc.startOffset, loc.endOffset)
  }
  function componentProperties(main) {
    const result = []
    for (const target of walk(main.children))
      for (const kind of ['slot', 'toggle', 'swap']) {
        const name = attr(target, kind)
        if (name === undefined) continue
        if (
          !identifier.test(name) ||
          reserved.has(name) ||
          name.startsWith('theme-') ||
          name.startsWith('on') ||
          result.some(p => p.name === name)
        )
          fail(target, 'Invalid or colliding property name')
        const tag = 'tagName' in target.node ? target.node.tagName : ''
        if (kind === 'slot' && (tag !== 'span' || target.children.some(c => 'tagName' in c.node)))
          fail(target, 'Text slot requires a text-only span')
        if (kind === 'swap' && tag !== 'ui-use') fail(target, 'Swap requires a nested instance')
        if (kind === 'toggle' && !['div', 'span', 'ui-use'].includes(tag))
          fail(target, 'Invalid toggle target')
        result.push({
          name,
          kind,
          target,
          value:
            kind === 'slot'
              ? target.children.map(c => ('value' in c.node ? c.node.value : '')).join('')
              : kind === 'toggle'
                ? String(attr(target, 'hidden') === undefined)
                : attr(target, 'component'),
        })
      }
    return result
  }

  /* ── library/variants ── */

  const uses = new WeakMap()
  const families = new WeakMap()
  const variantsAxes = main =>
    'attrs' in main.node
      ? main.node.attrs.filter(a => !['id', 'of'].includes(a.name)).map(a => a.name)
      : []
  const variants = main => families.get(main) ?? [main]
  function validAxis(key) {
    return (
      identifier.test(key) &&
      !reserved.has(key) &&
      !key.startsWith('on') &&
      !key.startsWith('theme-')
    )
  }
  function parseTuple(main, text) {
    const keys = variantsAxes(main),
      values = new Map()
    for (const part of text.split(',')) {
      const [key, value, extra] = part.trim().split('=')
      if (
        extra !== undefined ||
        !keys.includes(key) ||
        values.has(key) ||
        !value ||
        !identifier.test(value)
      )
        throw Error('Provide each axis once as name=value')
      values.set(key, value)
    }
    if (!keys.length || keys.length !== values.size) throw Error('Provide every axis')
    return values
  }
  function indexVariants(view) {
    uses.set(
      view,
      [...walk(view.roots)].filter(i => attr(i, 'component') !== undefined),
    )
    const templates = view.roots.filter(i => 'tagName' in i.node && i.node.tagName === 'template')
    for (const main of templates.filter(i => attr(i, 'id') !== undefined)) {
      const group = [main, ...templates.filter(i => attr(i, 'of') === attr(main, 'id'))],
        keys = variantsAxes(main),
        seen = new Set()
      for (const key of keys) if (!validAxis(key)) fail(main, 'Reserved variant axis')
      for (const item of group) {
        if (variantsAxes(item).sort().join() !== [...keys].sort().join())
          fail(item, 'Incomplete variant tuple')
        for (const key of keys)
          if (!identifier.test(attr(item, key) ?? '')) fail(item, 'Invalid variant value')
        if (componentProperties(item).some(p => keys.includes(p.name)))
          fail(item, 'Axis collides with property')
        const tuple = keys.map(k => attr(item, k)).join('|')
        if (seen.has(tuple)) fail(item, 'Duplicate variant tuple')
        seen.add(tuple)
        families.set(item, group)
      }
    }
    for (const item of templates)
      if (
        attr(item, 'of') !== undefined &&
        (!templates.some(m => attr(m, 'id') === attr(item, 'of')) || attr(item, 'id') !== undefined)
      )
        fail(item, 'Missing variant primary')
  }
  function selectVariant(main, use) {
    const result = variants(main).find(v =>
      variantsAxes(main).every(k => attr(v, k) === (attr(use, k) ?? attr(main, k))),
    )
    if (!result) fail(use, 'Unavailable variant tuple')
    return result
  }
  function editAttributes(html, item, values) {
    // Group insertions at the same tag boundary into one range.
    const edits = [...values].map(([k, v]) => attribute(item, k, v)),
      merged = new Map()
    for (const e of edits) {
      const old = merged.get(e.start)
      if (old && old.end === e.end) old.text += e.text
      else merged.set(e.start, { ...e })
    }
    return patch(html, [...merged.values()])
  }
  // The variant with the new value that keeps the most of the others. Overrides it does not know go.
  function switchVariant(s, main, use, key, value) {
    const keys = variantsAxes(main),
      current = selectVariant(main, use)
    const shared = v => keys.filter(k => attr(v, k) === attr(current, k)).length
    const target = variants(main)
      .filter(v => attr(v, key) === value)
      .sort((a, b) => shared(b) - shared(a))[0]
    const known = componentProperties(target),
      values = new Map(keys.map(k => [k, attr(target, k)]))
    for (const p of componentProperties(current))
      if (
        attr(use, p.name) !== undefined &&
        !known.some(q => q.name === p.name && q.kind === p.kind)
      )
        values.set(p.name, null)
    const html = s.read()
    s.apply(html, [replaceAllSource(html, editAttributes(html, use, values))], s.selection())
  }
  function renameAxis(s, view, main, old, name) {
    if (!variantsAxes(main).includes(old) || !validAxis(name) || variantsAxes(main).includes(name))
      throw Error('Invalid or existing axis name')
    const items = [
      ...variants(main),
      ...(uses.get(view) ?? []).filter(i => attr(i, 'component') === attr(main, 'id')),
    ]
    const edits = items
      .filter(i => attr(i, old) !== undefined)
      .flatMap(i => [attribute(i, old, null), attribute(i, name, attr(i, old))])
    s.apply(s.read(), edits, s.selection())
  }
  function renameValue(s, view, main, key, old, value) {
    if (
      !variantsAxes(main).includes(key) ||
      !identifier.test(value) ||
      !variants(main).some(v => attr(v, key) === old) ||
      variants(main).some(v => attr(v, key) === value)
    )
      throw Error('Invalid or existing axis value')
    const items = [
      ...variants(main),
      ...(uses.get(view) ?? []).filter(i => attr(i, 'component') === attr(main, 'id')),
    ]
    s.apply(
      s.read(),
      items.filter(i => attr(i, key) === old).map(i => attribute(i, key, value)),
      s.selection(),
    )
  }

  /* ── library/components ── */

  const libraries = new WeakMap()
  const origins = new WeakMap()
  const authoredStyles = new WeakMap()
  const sourceOf = item => origins.get(item) ?? item
  const library = view => libraries.get(view) ?? new Map()
  // Variants may supply a tuple-aware selector and their exact declared attribute names.
  const componentHooks = { select: selectVariant, attributes: variantsAxes }
  function index(view) {
    indexVariants(view)
    const mains = new Map()
    for (const item of walk(view.roots))
      if ('tagName' in item.node && item.node.tagName === 'template') {
        const name = attr(item, 'id') ?? attr(item, 'of')
        if (
          item.path.length !== 1 ||
          !name ||
          !identifier.test(name) ||
          (attr(item, 'id') !== undefined && mains.has(name))
        )
          fail(item, 'Invalid component definition')
        const roots = item.children.filter(c => 'tagName' in c.node)
        if (roots.length !== 1 || item.children.some(c => 'value' in c.node && c.node.value.trim()))
          fail(item, 'Component requires one root element')
        if (
          'tagName' in roots[0].node &&
          !['div', 'span', 'ui-use'].includes(roots[0].node.tagName)
        )
          fail(item, 'Invalid component root')
        componentProperties(item)
        if (attr(item, 'id') !== undefined) mains.set(name, item)
      }
    for (const item of walk(view.roots)) {
      if (!('tagName' in item.node)) continue
      const tag = item.node.tagName
      if (
        tag === 'template' &&
        item.node.attrs.some(
          a =>
            !['id', 'of'].includes(a.name) && !componentHooks.attributes?.(item).includes(a.name),
        )
      )
        fail(item, 'Unsupported template attribute')
      if (
        ['slot', 'toggle', 'swap'].some(k => attr(item, k) !== undefined) &&
        !view.roots.some(
          r => 'tagName' in r.node && r.node.tagName === 'template' && r.path[0] === item.path[0],
        )
      )
        fail(item, 'Property targets require a main')
      if (tag !== 'ui-use') continue
      if (item.children.length) fail(item, 'Instances must be empty')
      const main = mains.get(attr(item, 'component') ?? '')
      if (!main) fail(item, 'Missing component')
      const props = componentProperties(selectVariant(main, item))
      for (const a of item.node.attrs) {
        if (
          [
            'component',
            'slot',
            'toggle',
            'swap',
            'title',
            'style',
            'id',
            'hidden',
            'inert',
          ].includes(a.name) ||
          a.name === 'theme' ||
          a.name.startsWith('theme-') ||
          componentHooks.attributes?.(main).includes(a.name)
        )
          continue
        const p = props.find(p => p.name === a.name)
        if (!p) fail(item, 'Unknown component property: ' + a.name)
        if (p.kind === 'toggle' && !['true', 'false'].includes(a.value))
          fail(item, 'Boolean property requires true or false')
        if (p.kind === 'swap' && !mains.has(a.value)) fail(item, 'Missing swap component')
      }
    }
    libraries.set(view, mains)
    // Validate unused definitions too, with independent budgets.
    for (const main of view.roots.filter(i => 'tagName' in i.node && i.node.tagName === 'template'))
      expandItems(main.children, mains, [], { count: 0 })
  }
  function expandItems(items, mains, ancestry, budget, outer, overrides = new Map()) {
    return items.map(original => {
      if (!('tagName' in original.node))
        return { ...original, node: { ...original.node }, children: [] }
      if (original.node.tagName === 'template') return original
      if (++budget.count > 5000) fail(original, 'Component expansion exceeds 5000 elements')
      let item = {
        ...original,
        node: { ...original.node, attrs: original.node.attrs.map(a => ({ ...a })) },
        children: [],
        styles: original.styles.map(d => ({ ...d })),
        instancePath: outer,
      }
      origins.set(item, original)
      const swap = attr(original, 'swap'),
        toggle = attr(original, 'toggle'),
        slot = attr(original, 'slot')
      if (original.node.tagName === 'ui-use') {
        const name = (swap && overrides.get(swap)) ?? attr(original, 'component')
        if (ancestry.includes(name)) fail(original, 'Recursive component or swap')
        if (ancestry.length >= 32) fail(original, 'Component depth exceeds 32')
        const main = mains.get(name)
        if (!main) fail(original, 'Missing component')
        const selected = componentHooks.select?.(main, original) ?? main
        const values = new Map(
          componentProperties(selected).flatMap(p => {
            const v = attr(original, p.name)
            return v === undefined ? [] : [[p.name, v]]
          }),
        )
        // The use is replaced by its root, without a layout-changing wrapper.
        budget.count--
        const root = expandItems(
          selected.children,
          mains,
          [...ancestry, name],
          budget,
          outer ?? original.path,
          values,
        ).find(c => 'tagName' in c.node)
        item = { ...root, path: original.path, instancePath: outer ?? original.path }
        origins.set(item, original)
        if ('attrs' in item.node) {
          item.node = { ...item.node, attrs: item.node.attrs.filter(a => a.name !== 'id') }
          for (const a of original.node.attrs)
            if (
              ['title', 'hidden', 'inert', 'theme'].includes(a.name) ||
              a.name.startsWith('theme-')
            ) {
              item.node.attrs = item.node.attrs.filter(existing => existing.name !== a.name)
              item.node.attrs.push({ ...a })
            }
        }
        item.styles = [
          ...root.styles.filter(d => !original.styles.some(o => o.property === d.property)),
          ...original.styles,
        ]
      } else {
        item.children = expandItems(original.children, mains, ancestry, budget, outer, overrides)
        if (slot && overrides.has(slot))
          item.children = [
            {
              node: { value: overrides.get(slot) },
              path: [...item.path, 0],
              children: [],
              styles: [],
              instancePath: outer,
            },
            ...item.children.filter(child => 'data' in child.node),
          ]
      }
      if ('attrs' in item.node) {
        if (outer) item.node.attrs = item.node.attrs.filter(a => a.name !== 'id')
        if (!outer && original.node.tagName === 'ui-use' && attr(original, 'id') !== undefined)
          item.node.attrs.push({ name: 'id', value: attr(original, 'id') })
        if (slot && overrides.has(slot))
          item.node.attrs = item.node.attrs.filter(a => a.name !== 'bind-text')
        if (toggle && overrides.has(toggle)) {
          item.node.attrs = item.node.attrs.filter(a => a.name !== 'bind-visible')
          item.node.attrs = item.node.attrs.filter(a => a.name !== 'hidden')
          if (overrides.get(toggle) === 'false') item.node.attrs.push({ name: 'hidden', value: '' })
        }
      }
      authoredStyles.set(
        item,
        item.styles.map(d => ({ ...d })),
      )
      return item
    })
  }
  function expand(view) {
    view.roots = expandItems(view.roots, library(view), [], { count: 0 })
    function rebase(item, path) {
      item.path = path
      item.children.forEach((c, i) => rebase(c, [...path, i]))
    }
    for (const root of view.roots)
      if ('tagName' in root.node && root.node.tagName !== 'template') rebase(root, root.path)
  }
  function componentsAuthored(item) {
    const n = item.node
    if ('value' in n) return escapeText(n.value)
    if (!('tagName' in n)) return '<!--' + n.data + '-->'
    const attrs = n.attrs.filter(
      a => !['slot', 'toggle', 'swap', 'component', 'style'].includes(a.name),
    )
    const styles = authoredStyles.get(item) ?? item.styles
    if (styles.length)
      attrs.push({ name: 'style', value: styles.map(d => d.property + ':' + d.value).join(';') })
    return (
      '<' +
      n.tagName +
      attrs.map(a => ' ' + a.name + '="' + escapeAttribute(a.value) + '"').join('') +
      '>' +
      item.children.map(componentsAuthored).join('') +
      '</' +
      n.tagName +
      '>'
    )
  }
  const nameOf = main => attr(main, 'id') ?? attr(main, 'of')
  // One use of a main, by itself, as it would stand on a board.
  function sample(view, main) {
    const definitions = view.roots
      .filter(i => 'tagName' in i.node && ['template', 'style'].includes(i.node.tagName))
      .map(({ node }) =>
        view.html.slice(node.sourceCodeLocation.startOffset, node.sourceCodeLocation.endOffset),
      )
      .join('')
    const tuple = variantsAxes(main)
      .map(k => ' ' + k + '="' + attr(main, k) + '"')
      .join('')
    return project(
      definitions + '<ui-use component="' + nameOf(main) + '"' + tuple + '></ui-use>',
    ).roots.at(-1)
  }
  function detach(session, item) {
    const source = sourceOf(item),
      loc = source.node.sourceCodeLocation
    session.apply(
      session.read(),
      [{ start: loc.startOffset, end: loc.endOffset, text: componentsAuthored(item) }],
      [source.path],
    )
  }
  function override(session, use, name, value) {
    session.apply(
      session.read(),
      [attribute(sourceOf(use), name, value)],
      [use.instancePath ?? use.path],
    )
  }
  // The layer's name as an identifier, five words at most. An ID is unique in its
  // file; those in the layer go when it becomes a main.
  function nameFor(view, item) {
    const own = new Set(walk([item])),
      taken = new Set(reserved)
    for (const other of walk(view.roots)) if (!own.has(other)) taken.add(attr(other, 'id') ?? '')
    const words = label(item)
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
    // The fallback is free by itself, though no property may be called so.
    taken.delete('component')
    let name = words.match(/[a-z][a-z0-9]*(?:-[a-z0-9]+){0,4}/)?.[0] ?? 'component'
    // A layer without a name is labelled with its tag.
    if ('tagName' in item.node && name === item.node.tagName) name = 'component'
    return unused(taken, name, '-')
  }
  function createComponent(session, view, item) {
    if (item.instancePath) throw Error('Select authored content to create a main')
    const html = session.read(),
      loc = item.node.sourceCodeLocation
    if (!('tagName' in item.node) || !['div', 'span'].includes(item.node.tagName))
      throw Error('Select a frame or text')
    // The place stays with the board. A main is no board and has none.
    const place =
      item.path.length === 1
        ? ['x', 'y'].flatMap(key => {
            const old = loc.attrs?.[key]
            return old
              ? [
                  {
                    start: html.slice(0, old.startOffset).trimEnd().length,
                    end: old.endOffset,
                    text: '',
                    key: ' ' + key + '="' + attr(item, key) + '"',
                  },
                ]
              : []
          })
        : []
    const content = patch(html, [
      ...place,
      ...[...walk([item])].flatMap(i =>
        attr(i, 'id') !== undefined ? [attribute(i, 'id', null)] : [],
      ),
    ])
    // Recompute the end after removing IDs without touching the rest of the source.
    const removed = html.length - content.length
    const name = nameFor(view, item)
    const main =
      '<template id="' +
      name +
      '">' +
      content.slice(loc.startOffset, loc.endOffset - removed) +
      '</template>'
    const use = '<ui-use component="' + name + '"></ui-use>'
    const dimension = (key, fallback) => {
      const value = item.styles.find(d => d.property === key)?.value ?? ''
      return /^(?:0|\d+(?:\.\d+)?px)$/.test(value) ? value : fallback + 'px'
    }
    const replacement =
      item.path.length === 1
        ? '<div title="' +
          escapeAttribute(attr(item, 'title') ?? attr(item, 'id') ?? 'Artboard') +
          '" style="position:relative;width:' +
          dimension('width', 640) +
          ';height:' +
          dimension('height', 480) +
          '"' +
          place.map(p => p.key).join('') +
          '>' +
          use +
          '</div>'
        : use
    const edits = [{ start: loc.startOffset, end: loc.endOffset, text: replacement }]
    if (loc.endOffset === html.length) edits[0].text += main
    else edits.push({ start: html.length, end: html.length, text: main })
    const next = patch(html, edits)
    project(next)
    session.apply(html, edits, [item.path.length === 1 ? [...item.path, 0] : item.path])
  }

  /* ── canvas/components.projection ── */

  const componentsExtension = {
    order: 100,
    element: tag => tag === 'template' || tag === 'ui-use',
    attribute: (tag, key) =>
      (tag === 'template' && identifier.test(key) && !key.startsWith('on')) ||
      (['slot', 'toggle'].includes(key) && ['div', 'span', 'ui-use'].includes(tag)) ||
      (key === 'swap' && tag === 'ui-use') ||
      (tag === 'ui-use' && identifier.test(key) && !key.startsWith('on') && key !== 'src'),
    validate: index,
    expand,
  }

  // Token grammar and source index; no DOM or editor dependencies.
  /* ── library/variables ── */

  const tokenPattern = /^--[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
  const modePattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
  const alias = value => /^var\((--[a-z][a-z0-9]*(?:-[a-z0-9]+)*)\)$/.exec(value)?.[1]
  const collection = name => (name.slice(2).includes('-') ? name.slice(2).split('-')[0] : 'default')
  const bindingType = key => {
    if (['background-color', 'border-color', 'color'].includes(key)) return 'color'
    if (
      /^(?:width|height|min-width|min-height|max-width|max-height|gap|row-gap|column-gap|padding(?:-(?:top|right|bottom|left))?|margin(?:-(?:top|right|bottom|left))?|border-width|border-radius|font-size|letter-spacing|left|right|top|bottom)$/.test(
        key,
      )
    )
      return 'number'
    if (key === 'bind-text') return 'string'
    if (key === 'bind-visible') return 'boolean'
  }
  function literal(value) {
    if (
      /^(?:#[\da-fA-F]{3,4}|#[\da-fA-F]{6}|#[\da-fA-F]{8}|black|white|transparent|red|blue|green|gray)$/.test(
        value,
      )
    )
      return 'color'
    if (/^(?:\d*\.\d+|\d+)px$/.test(value)) return 'number'
    if (/^"[^"\\\r\n<>]*"$/.test(value) || /^'[^'\\\r\n<>]*'$/.test(value)) return 'string'
    if (/^(true|false)$/.test(value)) return 'boolean'
  }
  const selectors =
    /:root|\[theme(?:-([a-z][a-z0-9]*(?:-[a-z0-9]+)*))?="([a-z][a-z0-9]*(?:-[a-z0-9]+)*)"\]/y
  const models = new WeakMap()
  function tokens(view) {
    const cached = models.get(view)
    if (cached) return cached
    const model = {
      values: [],
      defaults: new Map(),
      types: new Map(),
      modes: new Map(),
      references: [],
      blocks: [],
    }
    const fail = (message, start = 0, end = view.html.length) => {
      throw new Diagnostic(message, start, end)
    }
    for (const item of walk(view.roots)) {
      if (!('tagName' in item.node) || item.node.tagName !== 'style') continue
      if (item.node.attrs.length) fail('Token style cannot have attributes')
      const loc = item.node.sourceCodeLocation,
        base = loc.startTag.endOffset
      // CSS skips the mark of the encoding at its start.
      const css = view.html.slice(base, loc.endTag.startOffset).replace(/^\uFEFF/, ' ')
      const invalid = (message = 'Invalid token stylesheet') =>
        fail(message, base, base + css.length)
      for (let at = skip(css, 0, true), close; at < css.length; at = skip(css, close + 1, true)) {
        selectors.lastIndex = at
        const match = selectors.exec(css),
          open = skip(css, selectors.lastIndex)
        if (!match || css[open] !== '{')
          return invalid('Only :root and exact theme selectors are allowed')
        close = until(css, open + 1, '}', invalid, true)
        if (close === css.length) invalid()
        const theme = match[2],
          group = match[1] ?? 'default',
          mode = theme ?? 'default'
        if (match[1] === 'default' || theme === 'default')
          fail('Default is reserved for root values')
        model.blocks.push({
          start: base + at,
          end: base + close + 1,
          close: base + close,
          collection: group,
          mode,
        })
        if (theme) {
          const modes = model.modes.get(group) ?? new Set()
          modes.add(mode)
          model.modes.set(group, modes)
        }
        const block = css.slice(open + 1, close),
          from = base + open + 1
        for (const pair of split(block, invalid)) {
          const { name, value } = pair,
            start = from + pair.start,
            end = from + pair.end
          if (!tokenPattern.test(name) || (!literal(value) && !alias(value)))
            fail('Invalid token name or value', start, end)
          const owner = collection(name)
          if (theme && owner !== group) fail('Token belongs to another collection', start, end)
          if (model.values.some(v => v.name === name && v.mode === mode))
            fail('Duplicate token declaration', start, end)
          const entry = {
            name,
            value,
            start,
            end,
            nameStart: from + pair.at,
            declarationEnd: from + skip(block, pair.end),
            mode,
            collection: owner,
          }
          model.values.push(entry)
          if (mode === 'default') model.defaults.set(name, entry)
          const ref = alias(value)
          if (ref) model.references.push({ name: ref, start: start + 4, end: end - 1 })
        }
      }
    }
    function type(name, stack = []) {
      if (stack.includes(name)) return fail('Token alias cycle: ' + [...stack, name].join(' → '))
      const known = model.types.get(name)
      if (known) return known
      const root = model.defaults.get(name)
      if (!root) return fail('Unknown token ' + name)
      const rootType = literal(root.value) ?? type(alias(root.value), [...stack, name])
      model.types.set(name, rootType)
      return rootType
    }
    for (const entry of model.values) model.types.set(entry.name, type(entry.name))
    // Explore only compatible scope assignments. Two different modes of the
    // same collection cannot be active at one consuming element.
    function check(name, scope, stack, expected) {
      const group = collection(name)
      if (!scope.has(group)) {
        for (const mode of ['default', ...(model.modes.get(group) ?? [])])
          check(name, new Map([...scope, [group, mode]]), stack, expected)
        return
      }
      if (stack.includes(name)) fail('Token alias cycle: ' + [...stack, name].join(' → '))
      const entry =
        model.values.find(v => v.name === name && v.mode === scope.get(group)) ??
        model.defaults.get(name)
      if (!entry) return fail('Unknown token ' + name)
      const ref = alias(entry.value)
      if (ref) check(ref, scope, [...stack, name], expected)
      else if (literal(entry.value) !== expected)
        fail('Token type differs between modes', entry.start, entry.end)
    }
    for (const [name, type] of model.types) check(name, new Map(), [], type)
    for (const item of walk(view.roots)) {
      if (!('attrs' in item.node)) continue
      for (const a of item.node.attrs) {
        if (a.name === 'theme' || a.name.startsWith('theme-')) {
          const group = a.name === 'theme' ? 'default' : a.name.slice(6)
          if (!model.modes.get(group)?.has(a.value)) fail('Unknown collection mode ' + a.value)
        }
        if (a.name === 'bind-text' || a.name === 'bind-visible') {
          if (model.types.get(a.value) !== bindingType(a.name))
            fail('Missing or mistyped binding ' + a.value)
          const loc = item.node.sourceCodeLocation.attrs[a.name],
            raw = view.html.slice(loc.startOffset, loc.endOffset)
          const offset = raw.indexOf(a.value)
          if (offset < 0) fail('Ambiguous binding source')
          model.references.push({
            name: a.value,
            start: loc.startOffset + offset,
            end: loc.startOffset + offset + a.value.length,
          })
        }
      }
      for (const d of item.styles) {
        const ref = alias(d.value)
        if (!ref) continue
        if (model.types.get(ref) !== bindingType(d.property))
          fail('Missing or mistyped binding ' + ref, d.start, d.end)
        model.references.push({ name: ref, start: d.start + 4, end: d.end - 1 })
      }
    }
    models.set(view, model)
    return model
  }
  function resolve(model, name, scope = new Map()) {
    const entry =
      model.values.find(v => v.name === name && v.mode === scope.get(collection(name))) ??
      model.defaults.get(name)
    if (!entry) throw Error('Unknown token ' + name)
    const ref = alias(entry.value)
    return ref ? resolve(model, ref, scope) : entry.value
  }
  function rename(model, old, name) {
    if (!tokenPattern.test(name) || model.defaults.has(name))
      throw Error('Choose a unique lowercase token name')
    if (collection(old) !== collection(name))
      throw Error('Rename must retain the collection prefix')
    return [
      ...model.values
        .filter(v => v.name === old)
        .map(v => ({ start: v.nameStart, end: v.nameStart + old.length, text: name })),
      ...model.references
        .filter(r => r.name === old)
        .map(r => ({ start: r.start, end: r.end, text: name })),
    ]
  }
  // A sheet has no empty declaration: a variable leaves with its semicolon.
  function remove(model, name, html) {
    if (model.references.some(r => r.name === name))
      throw Error('Variable is in use; unbind or replace its references first')
    return model.values
      .filter(v => v.name === name)
      .map(v => ({
        start: v.nameStart,
        end: v.declarationEnd + Number(html[v.declarationEnd] === ';'),
        text: '',
      }))
  }
  function setValue(model, name, value, mode = 'default') {
    const group = collection(name),
      entry = model.values.find(v => v.name === name && v.mode === mode)
    if (entry) return { start: entry.start, end: entry.end, text: value }
    const block = model.blocks.find(
      b => b.mode === mode && (mode === 'default' || b.collection === group),
    )
    if (block) {
      // Right after the last value: a semicolon behind that then ends the new one.
      const last = model.values.findLast(v => v.start > block.start && v.end < block.end),
        at = last?.end ?? block.close
      return { start: at, end: at, text: (last ? ';' : '') + name + ':' + value }
    }
    const selector =
      mode === 'default'
        ? ':root'
        : '[theme' + (group === 'default' ? '' : '-' + group) + '="' + mode + '"]'
    return { start: 0, end: 0, text: '<style>' + selector + '{' + name + ':' + value + '}</style>' }
  }

  /* ── library/modes ── */

  /** Each collection inherits independently. The caller walks expanded ancestry. */
  function modesScoped(item, parent) {
    const result = new Map(parent)
    if ('attrs' in item.node)
      for (const { name, value } of item.node.attrs) {
        if (name === 'theme') result.set('default', value)
        else if (name.startsWith('theme-')) result.set(name.slice(6), value)
      }
    return result
  }
  const modeAttribute = group => (group === 'default' ? 'theme' : 'theme-' + group)
  const localMode = (item, group) => attr(item, modeAttribute(group)) ?? ''

  /* ── canvas/variables.projection ── */

  const compiled = new WeakMap()
  const resolved = item => compiled.get(item)
  const extension = {
    order: 200,
    element: name => name === 'style',
    attribute: (tag, key, value) =>
      ['div', 'span', 'ui-use'].includes(tag) &&
      (key === 'bind-text' || key === 'bind-visible'
        ? tokenPattern.test(value)
        : (key === 'theme' || /^theme-[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(key)) &&
          modePattern.test(value)),
    binding: (key, value) => !key.startsWith('bind-') && !!bindingType(key) && !!alias(value),
    validate: view => {
      tokens(view)
    },
    resolve(view) {
      const model = tokens(view)
      function visit(item, parent) {
        const scope = modesScoped(item, parent),
          result = { styles: new Map(), scope }
        for (const d of item.styles) {
          const ref = alias(d.value)
          if (ref) result.styles.set(d.property, resolve(model, ref, scope))
        }
        if ('attrs' in item.node)
          for (const { name, value } of item.node.attrs) {
            if (name === 'bind-text') result.text = resolve(model, value, scope).slice(1, -1)
            if (name === 'bind-visible') result.visible = resolve(model, value, scope) === 'true'
          }
        compiled.set(item, result)
        item.children.forEach(child => visit(child, scope))
      }
      view.roots.forEach(item => visit(item, new Map()))
    },
    render(item, element) {
      const result = compiled.get(item)
      if (!result) return
      for (const [key, value] of result.styles) element.style.setProperty(key, value)
      if (result.text !== undefined) element.textContent = result.text
      if (result.visible !== undefined) element.hidden = !result.visible
    },
  }

  /* ── canvas/projection ── */

  const extensions = [componentsExtension, extension].sort((a, b) => a.order - b.order)

  function project(html) {
    const ids = new Set()
    const cuts = pictures(html)
    const nodes = fragment(html, (message, start, end) => {
      throw new Diagnostic(message, start, end)
    })
    function visit(nodes, parent) {
      return nodes.map((node, index) => {
        const path = [...parent, index]
        const item = { node, path, children: [], styles: [] }
        function fail(message) {
          const { startOffset, endOffset } = node.sourceCodeLocation
          throw new Diagnostic(message, startOffset, endOffset)
        }
        if ('tagName' in node) {
          const tag = node.tagName
          if (tag !== 'div' && tag !== 'span' && !extensions.some(e => e.element?.(tag)))
            fail('Unsupported element')
          for (const { name, value } of node.attrs) {
            if (name === 'style') {
              const attr = node.sourceCodeLocation.attrs[name]
              const raw = html.slice(attr.startOffset, attr.endOffset)
              const prefix = /^style[ \t\r\n\f]*=[ \t\r\n\f]*(["']?)/i.exec(raw)
              if (!prefix) return fail('Missing style value')
              // The reader normalizes newlines. CSS ranges must index the original bytes' UTF-16 text.
              const css = raw.slice(prefix[0].length, raw.length - prefix[1].length)
              if (css.replace(/\r\n?/g, '\n') !== value) return fail('Ambiguous style offsets')
              const base = attr.startOffset + prefix[0].length
              item.styleEnd = attr.endOffset - prefix[1].length
              item.styles = declarations(
                css,
                base,
                (k, v) => extensions.some(e => e.binding?.(k, v)),
                cuts
                  .filter(c => c.from >= base && c.to <= attr.endOffset)
                  .map(c => ({ ...c, from: c.from - base, to: c.to - base })),
              )
            } else if (name === 'id') {
              if (!value || /\s/.test(value) || ids.has(value)) fail('Invalid or duplicate ID')
              ids.add(value)
            } else if (name === 'hidden' || name === 'inert') {
              if (value && value !== name) fail('Invalid boolean')
            } else if ((name === 'x' || name === 'y') && tag === 'div' && !parent.length) {
              // A board's place on the canvas, in canvas pixels.
              if (!/^-?\d+(\.\d+)?$/.test(value)) fail('Unsupported attribute')
            } else if (name !== 'title' && !extensions.some(e => e.attribute?.(tag, name, value)))
              fail('Unsupported attribute')
          }
          item.children = visit(kids(node), path)
        }
        return item
      })
    }
    const view = { html, roots: visit(nodes, []) }
    for (const phase of ['validate', 'expand', 'resolve'])
      for (const extension of extensions) extension[phase]?.(view)
    return view
  }

  function attr(item, key) {
    return 'attrs' in item.node ? item.node.attrs.find(a => a.name === key)?.value : undefined
  }
  function label(item) {
    const { node, children } = item
    if ('value' in node) return node.value.trim()
    return (
      attr(item, 'title') ||
      attr(item, 'id') ||
      children
        .filter(c => 'value' in c.node)
        .map(label)
        .join(' ')
        .trim() ||
      ('tagName' in node ? node.tagName : '')
    )
  }
  function* walk(items) {
    for (const item of items) {
      yield item
      yield* walk(item.children)
    }
  }
  const visibleRoots = items =>
    items.filter(
      i =>
        !i.styles.some(d => d.property === 'display' && d.value.trim() === 'none') &&
        attr(i, 'hidden') === undefined &&
        ('tagName' in i.node ? !['style', 'template'].includes(i.node.tagName) : !!label(i)),
    )
  // A name that is not in use: Text, Text 2, Text 3.
  function unused(used, name, space = ' ') {
    let next = name
    for (let n = 2; used.has(next); n++) next = name + space + n
    used.add(next)
    return next
  }

  /* ── source/session ── */

  function copy(paths) {
    return Object.freeze(paths.map(path => Object.freeze([...path])))
  }
  function signal() {
    const listeners = new Set()
    return {
      add(fn) {
        listeners.add(fn)
        return () => {
          listeners.delete(fn)
        }
      },
      emit() {
        for (const fn of [...listeners]) fn()
      },
    }
  }
  function createSession(html = '') {
    project(html)
    let current = { html, paths: copy([]) }
    const past = [],
      future = []
    const source = signal(),
      selection = signal()
    // The merge string of the apply that made the current snapshot.
    let merged
    const keep = () => ({ file: pack(current.html), paths: current.paths })
    function show(html, paths) {
      current = { html, paths: copy(paths) }
      source.emit()
      selection.emit()
    }
    function move(from, to) {
      merged = undefined
      const next = from.pop()
      if (!next) return
      to.push(keep())
      show(unpack(next.file), next.paths)
    }
    return {
      read: () => current.html,
      selection: () => current.paths,
      onChange: source.add,
      onSelection: selection.add,
      select(paths) {
        current = { ...current, paths: copy(paths) }
        selection.emit()
      },
      apply(before, edits, next = [], merge) {
        if (before !== current.html) throw Error('Stale source')
        const html = patch(before, edits)
        if (html === before) return
        project(html)
        future.length = 0
        if (!merge || merge !== merged) {
          past.push(keep())
          merged = undefined
        }
        show(html, next)
        merged = merge
      },
      undo: () => move(past, future),
      redo: () => move(future, past),
      canUndo: () => !!past.length,
      canRedo: () => !!future.length,
    }
  }

  /* ── canvas/boards ── */

  // The space between two boards, and the width of a row of them.
  const gap = 64
  const rowWidth = boards => boards.reduce((sum, b) => sum + b.width, 0) + gap * (boards.length - 1)
  // Canvas pixels per board. A board without x or y takes it from its place in
  // the row, which is laid out as if no board had a position.
  function slots(boards) {
    let row = 0
    return boards.map(b => {
      const slot = { x: b.x ?? row, y: b.y ?? 0 }
      row += b.width + gap
      return slot
    })
  }
  // Where a new board goes: right of the rightmost board, level with the highest.
  function free(boards) {
    return !boards.length
      ? { x: 0, y: 0 }
      : {
          x: Math.max(...boards.map(b => b.x + b.width)) + gap,
          y: Math.min(...boards.map(b => b.y)),
        }
  }
  // The viewport copies x and y from the source onto the live root.
  function position(el) {
    const read = key => {
      const value = el?.getAttribute(key)
      return value == null ? undefined : Number(value)
    }
    return { x: read('x'), y: read('y') }
  }
  // A text board has no root element. It and an instance keep their row slot.
  const root = b => b.elements.get(String(b.item.path[0]))
  const boardsPx = (value, fallback) => (value?.endsWith('px') ? parseFloat(value) : fallback)
  // Every board's frame, read from its live root.
  function boxes(boards) {
    const sizes = boards.map(b => {
      const el = root(b)
      return {
        ...position(el),
        width: boardsPx(el?.style.width, 640),
        height: boardsPx(el?.style.height, 480),
      }
    })
    return slots(sizes).map((slot, i) => ({
      ...slot,
      width: sizes[i].width,
      height: sizes[i].height,
    }))
  }
  // A div at the top level, the one kind of board with a place of its own.
  const div = i => 'tagName' in i.node && i.node.tagName === 'div' && !i.instancePath
  const has = (i, key) => attr(i, key) !== undefined
  // Every board that holds a place, but for those `moves` picks: the frames,
  // and each hidden board with both x and y, sized from the source as it has
  // no frame. It still stands there once it is shown.
  function held(w, moves = () => false) {
    const all = boxes(w.boards),
      shown = new Map(w.boards.map((b, i) => [b.item, all[i]]))
    const side = (i, key, fallback) =>
      boardsPx(i.styles.find(d => d.property === key)?.value, fallback)
    const box = i =>
      shown.get(i) ?? {
        x: Number(attr(i, 'x')),
        y: Number(attr(i, 'y')),
        width: side(i, 'width', 640),
        height: side(i, 'height', 480),
      }
    return {
      box,
      stay: w.view.roots
        .filter(i => !moves(i) && (shown.has(i) || (div(i) && has(i, 'x') && has(i, 'y'))))
        .map(box),
    }
  }
  // The place for a new board, in a file that places boards. Otherwise the
  // board is appended and its row slot is that same place.
  function spot(w) {
    if (w.view.roots.some(i => div(i) && (has(i, 'x') || has(i, 'y')))) return free(held(w).stay)
  }
  // A number as the attribute spells it: plain digits, never an exponent.
  // Adding 0 turns -0, which would be written as "-0", into 0.
  const digits = n =>
    (Math.max(-Number.MAX_VALUE, Math.min(Number.MAX_VALUE, n)) + 0).toLocaleString('en-US', {
      useGrouping: false,
      maximumFractionDigits: 20,
    })
  // Boards inserted among the others push the row along, so they are placed
  // once they stand in it: side by side, right of every board that stays put.
  // A hidden one is placed too, or it would keep the 0 it was inserted with.
  function boardsArrange(w, fresh) {
    const moves = i => fresh(i) && div(i) && has(i, 'x')
    const { box, stay } = held(w, moves),
      at = free(stay)
    return w.view.roots.filter(moves).map(item => {
      const x = digits(at.x)
      at.x += box(item).width + gap
      return { item, x, y: digits(at.y) }
    })
  }
  // A board as the gestures see a layer: its frame in viewport pixels, and
  // the instructions that put the frame at another rectangle. Only a div
  // that is no instance has a place, and so can move and resize.
  function board(w, path) {
    const index = w.boards.findIndex(b => b.item.path[0] === path[0]),
      b = w.boards[index]
    if (path.length !== 1 || !b || !div(b.item) || !root(b) || locked(w, path)) return
    const box = boxes(w.boards)[index],
      rect = b.frame.getBoundingClientRect(),
      z = w.zoom
    // Whole canvas pixels. An edge that stays keeps its place to the pixel.
    function propose(target) {
      const edge = key => Math.round((target[key] - rect[key]) / z)
      const ops = []
      const left = edge('left'),
        top = edge('top')
      const side = (property, near, far) => {
        if (round((target[property] - rect[property]) / z))
          ops.push({
            kind: 'style',
            path,
            property,
            value: Math.max(1, Math.round(box[property]) + far - near) + 'px',
          })
      }
      side('width', left, edge('right'))
      side('height', top, edge('bottom'))
      // A moved board is placed on both axes, also when it left its row slot along one.
      if (left || top)
        for (const [name, value] of [
          ['x', box.x + left],
          ['y', box.y + top],
        ])
          ops.push({ kind: 'attr', path, name, value: digits(Math.round(value) || 0) })
      return ops
    }
    return {
      propose,
      path,
      item: b.item,
      rect,
      parent: [],
      absolute: true,
      dependent: false,
      minWidth: z,
      minHeight: z,
      maxWidth: Infinity,
      maxHeight: Infinity,
    }
  }
  // Selected boards follow the pointer and snap to the frames of the others.
  // A resize pushes the row along, so the boards after it that stand in the
  // row are no targets.
  function reshaping(w, paths, handle, x, y) {
    const items = paths.flatMap(p => (p.length === 1 ? (board(w, p) ?? []) : []))
    if (!items.length) return
    const first = w.boards.findIndex(b => b.item === items[0].item)
    const g = transforming(w, items, handle, x, y, undefined, () =>
      w.boards.flatMap((b, i) =>
        items.some(l => l.item === b.item) ||
        (handle && i > first && position(root(b)).x === undefined)
          ? []
          : b.frame.getBoundingClientRect(),
      ),
    )
    // Alt leaves the boards where they are and puts a duplicate at the new place.
    return handle
      ? g
      : {
          ...g,
          move(e, cx, cy) {
            const ops = g.move(e, cx, cy)
            return e.altKey && ops.length
              ? [...items.map(({ path }) => ({ kind: 'copy', path })), ...ops]
              : ops
          },
        }
  }
  const boardMoving = (w, paths, x, y) => reshaping(w, paths, '', x, y)
  const boardResizing = (w, paths, handle, x, y) =>
    paths.every(p => p.length === 1) ? reshaping(w, paths, handle, x, y) : undefined

  /* ── workspace/ui ── */

  // The parts every panel is made of. They are plain elements: the browser
  // brings the behaviour, workspace.css the look.

  const box = (x, y, w, h = w, r = 1) => {
    const arc = `a${r} ${r} 0 0 1 `
    return `M${x + r} ${y}h${w - 2 * r}${arc}${r} ${r}v${h - 2 * r}${arc}${-r} ${r}h${2 * r - w}${arc}${-r} ${-r}v${2 * r - h}${arc}${r} ${-r}Z`
  }
  const dot = (x, y, r) => box(x - r, y - r, 2 * r, 2 * r, r)
  // A line of no length is a round dot.
  const dots = (...at) => at.flatMap(x => at.map(y => `M${x} ${y}h0`)).join('')
  const letter = 'M9.5 15.5L12 8.5L14.5 15.5M10.5 13.5H13.5'
  // One path per glyph, drawn on a 24 px grid with a 1 px line. Straight lines
  // lie on half pixels, tools are 16 px large, signs inside fields 10 to 14.
  const icons = {
    Expand: 'M10.5 8.5L14 12L10.5 15.5',
    Collapse: 'M8.5 10.5L12 14L15.5 10.5',
    Hide:
      'M4 12C5.5 9 8.5 7 12 7S18.5 9 20 12C18.5 15 15.5 17 12 17S5.5 15 4 12Z' + dot(12, 12, 2.5),
    Show: 'M4 10.5Q12 18 20 10.5M12 14.5V17.5M7 13L5.5 15.5M17 13L18.5 15.5',
    Lock: box(6.5, 11.5, 11, 8) + 'M8.5 11.5V8a3.5 3.5 0 0 1 6.8-1',
    Unlock: box(6.5, 11.5, 11, 8) + 'M8.5 11.5V8a3.5 3.5 0 0 1 7 0V11.5',
    Component: 'M12 4.5L19.5 12L12 19.5L4.5 12Z',
    Frame: 'M7.5 4V20M16.5 4V20M4 7.5H20M4 16.5H20',
    Text: 'M4.5 7.5V4.5H19.5V7.5M12 4.5V19.5M9.5 19.5H14.5',
    Box: box(4.5, 4.5, 15, 15, 1.5),
    Image: box(4.5, 4.5, 15, 15, 1.5) + 'M4.5 15.5L9 11L14 16L16.5 13.5L19.5 16.5' + dot(15, 9, 1),
    Select:
      'M6.1 4.8L18.9 9.6a.7.7 0 0 1 0 1.3L13.8 12.8a1.7 1.7 0 0 0-1 1L10.9 18.9a.7.7 0 0 1-1.3 0L4.8 6.1A1 1 0 0 1 6.1 4.8Z',
    Hand: 'M8.5 13.5V7a1.25 1.25 0 0 1 2.5 0V11.5V5.5a1.25 1.25 0 0 1 2.5 0V11.5V6.5a1.25 1.25 0 0 1 2.5 0V12V9a1.25 1.25 0 0 1 2.5 0V14.5C18.5 18 16.5 20 13.5 20C10.5 20 9.5 18.5 8 16L5.8 12.8C5 11.5 6.6 10.3 7.6 11.5Z',
    Board: box(4.5, 4.5, 15, 15, 1.5) + 'M12 8.5V15.5M8.5 12H15.5',
    Design:
      'M5.5 18.5L6.4 14.6L15.3 5.7a1 1 0 0 1 1.4 0L18.3 7.3a1 1 0 0 1 0 1.4L9.4 17.6ZM13.5 7.5L16.5 10.5',
    Code: 'M9 7.5L4.5 12L9 16.5M15 7.5L19.5 12L15 16.5',
    Menu: 'M5.5 8.5H18.5M5.5 12.5H18.5M5.5 16.5H18.5',
    Layers: 'M12 4.5L19 8.5L12 12.5L5 8.5ZM5 12L12 16L19 12M5 15.5L12 19.5L19 15.5',
    Assets:
      'M12 4.5L15 7.5L12 10.5L9 7.5ZM12 13.5L15 16.5L12 19.5L9 16.5ZM7.5 9L10.5 12L7.5 15L4.5 12ZM16.5 9L19.5 12L16.5 15L13.5 12Z',
    Variables:
      'M11.5 4.8a1 1 0 0 1 1 0L18 8a1 1 0 0 1 .5.9V15.1A1 1 0 0 1 18 16L12.5 19.2a1 1 0 0 1-1 0L6 16A1 1 0 0 1 5.5 15.1V8.9A1 1 0 0 1 6 8Z' +
      dot(12, 12, 1.75),
    Save: 'M12 5V14.5M8.5 11L12 14.5L15.5 11M5.5 15.5V17.5a1 1 0 0 0 1 1H17.5a1 1 0 0 0 1-1V15.5',
    Undo: 'M9 6L5.5 9.5L9 13M5.5 9.5H14a4.5 4.5 0 0 1 0 9H11',
    Redo: 'M15 6L18.5 9.5L15 13M18.5 9.5H10a4.5 4.5 0 0 0 0 9H13',
    Panel: box(5.5, 6.5, 13, 11, 1.5) + 'M9.5 6.5V17.5',
    Search: dot(11, 11, 4.5) + 'M14.5 14.5L18 18',
    Plus: 'M12 6.5V17.5M6.5 12H17.5',
    Minus: 'M6.5 12H17.5',
    Close: 'M7.5 7.5L16.5 16.5M16.5 7.5L7.5 16.5',
    Copy: box(8.5, 8.5, 10) + 'M5.5 14.5V6.5a1 1 0 0 1 1-1H14.5',
    Trash:
      'M5.5 7.5H18.5M9.5 7.5V6.5a1 1 0 0 1 1-1H13.5a1 1 0 0 1 1 1V7.5M7.5 7.5L8 17.5a1 1 0 0 0 1 1H15a1 1 0 0 0 1-1L16.5 7.5',
    Detach: 'M10 8.5H8a3.5 3.5 0 0 0 0 7H10M14 8.5H16a3.5 3.5 0 0 1 0 7H14M12 4.5V6.5M12 17.5V19.5',
    Rotation: 'M7.5 7.5V16.5H16.5M7.5 12a4.5 4.5 0 0 1 4.5 4.5',
    Opacity: box(6.5, 6.5, 11) + 'M6.8 17.2L17.2 6.8M12 17.5L17.5 12',
    'Corner radius':
      'M6.5 9.5V8.5a2 2 0 0 1 2-2H9.5M14.5 6.5H15.5a2 2 0 0 1 2 2V9.5M17.5 14.5V15.5a2 2 0 0 1-2 2H14.5M9.5 17.5H8.5a2 2 0 0 1-2-2V14.5',
    Corners: 'M6.5 9.5V6.5H9.5M14.5 6.5H17.5V9.5M17.5 14.5V17.5H14.5M9.5 17.5H6.5V14.5',
    Corner: 'M7.5 16.5V11.5a4 4 0 0 1 4-4H16.5',
    Gap: 'M7.5 6.5V17.5M16.5 6.5V17.5M12 10V14',
    Padding: box(6.5, 6.5, 11) + 'M9.5 9.5V14.5M14.5 9.5V14.5',
    Side: 'M6.5 6.5H17.5' + box(9.5, 10.5, 5),
    Sides: box(5.5, 5.5, 13, 13, 1.5) + box(8.5, 8.5, 7),
    'Inner shadow': box(5.5, 5.5, 13, 13, 1.5) + 'M5.5 8.5H18.5',
    'Drop shadow': box(6.5, 4.5, 11, 12, 1.5) + 'M6.5 19.5H17.5',
    'Layer blur': dots(6, 10, 14, 18),
    'Background blur': box(5.5, 5.5, 13, 13, 1.5) + dots(9, 12, 15),
    Spread: dot(12, 12, 2.5) + 'M12 6h0M12 18h0M6 12h0M18 12h0M8 8h0M16 8h0M8 16h0M16 16h0',
    Grid: box(5.5, 5.5, 13) + 'M9.5 5.5V18.5M14.5 5.5V18.5M5.5 9.5H18.5M5.5 14.5H18.5',
    Columns: box(6.5, 5.5, 4, 13) + box(13.5, 5.5, 4, 13),
    'Stroke width': 'M6 7.5H18M6 11H18M6 12H18M6 15.5H18M6 16.5H18M6 17.5H18',
    Absolute: 'M12 4.5V7.5M12 16.5V19.5M4.5 12H7.5M16.5 12H19.5' + box(9.5, 9.5, 5),
    Flow: box(4.5, 4.5, 6) + box(4.5, 13.5, 6) + 'M16.5 4.5V19.5M13.5 16.5L16.5 19.5L19.5 16.5',
    Wrap: 'M6 8.5H15.5a3 3 0 0 1 0 6H8.5M11 12L8.5 14.5L11 17',
    AutoLayout: box(5.5, 5.5, 7, 5) + box(5.5, 13.5, 5) + 'M16.5 12.5V18.5M13.5 15.5H19.5',
    AlignEdge: 'M6.5 5.5V18.5M9.5 9.5H18.5M9.5 14.5H15.5',
    AlignCentre: 'M12 5.5V18.5M6.5 9.5H17.5M8.5 14.5H15.5',
    Distribute: 'M5.5 5.5V18.5M18.5 5.5V18.5' + box(9.5, 8.5, 5, 7),
    'Text left': 'M5.5 7.5H18.5M5.5 11.5H13.5M5.5 15.5H16.5',
    'Text center': 'M5.5 7.5H18.5M8 11.5H16M7 15.5H17',
    'Text right': 'M5.5 7.5H18.5M10.5 11.5H18.5M7.5 15.5H18.5',
    'line height': 'M7 5.5H17M7 18.5H17' + letter,
    'letter spacing': 'M6.5 7V17M17.5 7V17' + letter,
  }
  // A glyph is decoration: the control that holds it carries the name.
  function icon(name, turn = 0) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    const path = document.createElementNS(svg.namespaceURI, 'path')
    path.setAttribute('d', icons[name])
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('class', 'glyph')
    svg.setAttribute('aria-hidden', 'true')
    if (turn) svg.style.rotate = turn * 90 + 'deg'
    svg.append(path)
    return svg
  }

  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag)
    Object.assign(node, props)
    node.append(...children)
    return node
  }
  // A button with a glyph shows only the glyph. Its name stays its text.
  function button(name, run, glyph = '', turn = 0) {
    const b = el('button', { type: 'button', title: name, onclick: run }, name)
    if (glyph) {
      b.className = 'icon'
      b.prepend(icon(glyph, turn))
    }
    return b
  }
  // Figma's columns: two of equal width and one for a 24 px button.
  const row = (...children) => el('div', { className: 'row' }, ...children)
  const heading = (title, ...actions) => row(el('h4', {}, title), ...actions)

  // The title row of a dialog or a picker.
  const titled = (title, close, run) =>
    el('div', { className: 'title' }, el('h2', {}, title), button(close, run, 'Close'))

  // Puts an open popover left of `right`, inside the window.
  function uiPlace(box, right, top) {
    box.style.left = Math.max(0, right - box.offsetWidth) + 'px'
    box.style.top = Math.max(8, Math.min(top, innerHeight - box.offsetHeight - 8)) + 'px'
  }

  // The keyboard arrives at a control. Typing replaces what a field holds.
  function enter(control) {
    control?.focus()
    if (control instanceof HTMLInputElement) control.select()
  }

  // The keys of an open menu: arrows go around in it, and Tab as many items as the caller says. Escape closes it.
  function roam(menu, e, leave, tab) {
    if (e.isComposing || !menu.matches(':popover-open')) return
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : e.key === 'Tab' ? tab : 0
    if (e.key === 'Escape') {
      menu.hidePopover()
      leave()
    } else if (step) {
      const items = [...menu.querySelectorAll('button:enabled:not([hidden])')],
        i = items.indexOf(document.activeElement)
      items.at(i < 0 && step < 0 ? -1 : (i + step) % items.length)?.focus()
    } else return
    e.preventDefault()
    e.stopPropagation()
  }

  // Enter writes a field by leaving it. Escape first gives up what was typed, and closes only the settings it is in.
  function leave(e, input, initial) {
    if (e.isComposing || !['Enter', 'Escape'].includes(e.key)) return
    e.preventDefault()
    if (e.key === 'Escape') {
      input.value = initial
      e.stopPropagation()
    }
    input.blur()
    if (e.key === 'Escape') input.closest('.settings')?.hidePopover()
  }

  // Runs an action and shows what it throws, in the open dialog or under the editor.
  const guarded = (dialogs, status) => run => {
    try {
      status.textContent = ''
      run()
    } catch (e) {
      const open = dialogs.querySelector('dialog[open]')
      status.textContent = e.message
      ;(open?.querySelector('.foot') ?? open ?? dialogs).append(status)
    }
  }

  // The options of a select, in place of those it has.
  function fill(s, options) {
    for (const old of [...s.options]) old.remove()
    s.append(
      ...options.map(o => {
        const option = el('option', { value: o.value, disabled: !!o.disabled }, o.text ?? o.value)
        if (o.disabled) option.title = o.disabled
        if (o.more) option.dataset.more = o.more
        if (o.font) option.style.fontFamily = o.font
        return option
      }),
    )
  }
  // A real select. `more` shows in the open list only: "Hug", then "Hug contents".
  function select(name, options, value, change) {
    const s = el('select', { title: name, ariaLabel: name, onchange: () => change(s.value) })
    // Chromium cuts a long text with an ellipsis only in an own button. WebKit cuts it
    // by itself and copies every option into this one, so it is told apart by a property.
    if (CSS.supports('(appearance:base-select) and (overflow-clip-margin:content-box)'))
      s.append(el('button', { disabled: true }, document.createElement('selectedcontent')))
    fill(s, options)
    s.value = value
    // The list opens with its chosen row over the field: workspace.css needs the row and the count.
    for (const type of ['focus', 'pointerdown', 'keydown'])
      s.addEventListener(type, () => {
        s.style.setProperty('--i', String(s.selectedIndex))
        s.style.setProperty('--n', String(s.length))
      })
    return s
  }

  /* ── source/styles ── */

  // Null takes a declaration away. Beside them `style` is the style itself, for
  // changes that come and go without a trace: '' keeps it when nothing stays in
  // it, null takes the attribute too.
  const stylesSides = ['top', 'right', 'bottom', 'left']
  const corners = ['top-left', 'top-right', 'bottom-right', 'bottom-left']
  function styles(html, item, changes) {
    const edits = [],
      additions = []
    const { style, ...pending } = changes
    // When the shorthand wins, edit its component in place. A later
    // longhand remains independently editable, even in a linked edit.
    for (const short of ['padding', 'border-radius']) {
      const d = item.styles.find(s => s.property === short)
      if (!d) continue
      const [a, b = a, c = a, e = b] = d.value.split(/\s+/)
      const values = [a, b, c, e]
      const names =
        short === 'padding'
          ? stylesSides.map(x => 'padding-' + x)
          : corners.map(x => 'border-' + x + '-radius')
      names.forEach((name, i) => {
        const long = item.styles.find(s => s.property === name)
        if (pending[name] && (!long || long.start < d.start)) {
          values[i] = pending[name]
          delete pending[name]
          pending[short] = values.join(' ')
        }
      })
    }
    const border = item.styles.find(d => d.property === 'border')
    if (border) {
      // The supported shorthand is width style [color], or a reset.
      // Leave later longhands independent and shadowed declarations intact.
      const reset = /^(none|0)$/i.test(border.value)
      const laterStyle = item.styles.some(
        d => d.property === 'border-style' && d.start > border.start,
      )
      const parts = reset ? ['1px', 'solid'] : border.value.split(/\s+/)
      const moved = []
      let changed = false
      for (const [i, name] of ['border-width', 'border-style', 'border-color'].entries()) {
        const long = item.styles.find(d => d.property === name)
        const value = pending[name]
        // A later style can expose the reset's implicit width. Keep that
        // reset intact and move only overridden edits past it.
        if (reset && laterStyle) {
          if (value && long && long.start < border.start) {
            pending[name] = null
            moved.push(name + ':' + value)
          }
        } else if (value && (!long || long.start < border.start)) {
          parts[i] = value
          changed = true
          delete pending[name]
        }
      }
      if (moved.length)
        edits.push({ start: border.end, end: border.end, text: ';' + moved.join(';') })
      if (changed) pending.border = parts.join(' ')
    }
    const gone = []
    for (const [key, value] of Object.entries(pending)) {
      const d = item.styles.find(s => s.property === key)
      if (!d) {
        if (value !== null) additions.push(key + ':' + value)
      } else if (value === null) gone.push(d)
      else if (value !== d.value) edits.push(stylePatch(item, key, value))
    }
    const kept = item.styles.findLast(d => !gone.includes(d)),
      last = item.styles.at(-1)
    if (style === null && !kept && !additions.length) {
      const at = item.node.sourceCodeLocation.attrs?.style
      return at ? [{ start: at.startOffset - 1, end: at.endOffset, text: '' }] : []
    }
    const closed = !!last && html.slice(last.end, item.styleEnd).includes(';')
    let added = additions.join(';')
    // A declaration goes with the semicolon behind it. Without a trace the one
    // before it goes instead, if it would now end a style that had none there.
    for (const d of gone) {
      let start = html.lastIndexOf(d.property, d.start),
        end = d.end,
        text = ''
      if (d === last && added) {
        // What comes takes the place of the last one, and so its ending.
        text = (kept || style !== undefined ? '' : ';') + added
        added = ''
      } else if (
        style !== undefined &&
        !additions.length &&
        !(kept && (closed || kept.start > d.start))
      ) {
        if (d !== item.styles[0]) start = html.lastIndexOf(';', start)
      } else if (d !== last || closed) end = html.indexOf(';', end) + 1
      edits.push({ start, end, text })
    }
    if (added) {
      const i = added.indexOf(':'),
        edit = stylePatch(item, added.slice(0, i), added.slice(i + 1))
      // So does what comes after it. A semicolon that stands alone is an ending too.
      if (closed) edit.text += ';'
      else if (!last && attr(item, 'style')?.includes(';'))
        edit.start = edit.end = html.lastIndexOf(';', item.styleEnd)
      edits.push(edit)
    }
    return edits
  }

  /* ── workspace/layout ── */

  const axes = ['width', 'height']
  // Fill ownership travels with the element's own source through Save, Open,
  // clipboard and moves: <!--artboard-fill/1 width|width=80px;flex--> lists
  // the Fill axes and each declaration Fill displaced (bare name: absent).
  const prefix = 'artboard-fill/'
  const longhands = { 'flex-grow': '1', 'flex-shrink': '1', 'flex-basis': '0px' }
  const authored = (item, k) => item.styles.find(d => d.property === k)?.value
  // Absent, ambiguous, malformed or stale records leave the CSS authored.
  function owner(item) {
    let valid
    for (const child of item.children) {
      if (!('data' in child.node) || !child.node.data.startsWith(prefix + '1 ')) continue
      const parsed = readRecord(item, child, child.node.data)
      if (!parsed) continue
      if (valid) return
      valid = parsed
    }
    return valid
  }
  function readRecord(item, record, data) {
    const match = /^artboard-fill\/1 (width|height|width,height|height,width)\|([^|]*)$/.exec(data)
    if (!match) return
    const fill = match[1].split(','),
      original = {},
      generated = {}
    for (const part of match[2].split(';')) {
      const [k, v, extra] = part.split('=')
      if (!/^[a-z-]+$/.test(k) || k in original || v === '' || extra !== undefined) return
      if (v !== undefined) {
        try {
          const parsed = declarations(k + ':' + v, 0, (key, value) =>
            extensions.some(e => e.binding?.(key, value)),
          )
          if (parsed.length !== 1 || parsed[0].value !== v) return
        } catch {
          return
        }
      }
      original[k] = v ?? null
    }
    for (const a of fill) {
      generated[a] = 'auto'
      if ('min-' + a in original) Object.assign(generated, { flex: '1 1 0px', ['min-' + a]: '0px' })
      else generated['align-self'] = 'stretch'
    }
    // Only a main-axis Fill writes flex declarations. A two-axis record
    // must describe one main and one cross axis, regardless of direction.
    if (fill.length === 2 && (!generated.flex || !generated['align-self'])) return
    if (generated.flex) for (const k in longhands) if (k in original) generated[k] = longhands[k]
    const keys = Object.keys(original)
    if (
      keys.length !== Object.keys(generated).length ||
      keys.some(k => !Object.hasOwn(generated, k) || authored(item, k) !== generated[k])
    )
      return
    return { fill, original, record }
  }
  // One instruction per change of every plan: a record's name is no property.
  const writes = plans =>
    [...plans].flatMap(([item, css]) =>
      Object.entries(css).map(([property, value]) =>
        property.startsWith('artboard-')
          ? { kind: 'note', path: item.path, name: property, value }
          : { kind: 'style', path: item.path, property, value },
      ),
    )
  function apply(w, plans, next) {
    commit(w, writes(plans), { records: next })
  }
  // `also` fixes the other axis in the same change, as a corner drag does.
  function sizing(item, next, column, axis, mode = 'Fixed', size = 0, also) {
    const old = owner(item)
    const fill = (old?.fill ?? []).filter(a => a !== axis && also === undefined)
    if (axis && mode === 'Fill') fill.push(axis)
    const css = { ...old?.original },
      original = {}
    function own(k, value) {
      original[k] = k in css ? css[k] : (authored(item, k) ?? null)
      css[k] = value
    }
    for (const a of fill) {
      own(a, 'auto')
      if ((a === 'height') === column) {
        own('flex', '1 1 0px')
        for (const [prop, value] of Object.entries(longhands))
          if (authored(item, prop)) own(prop, value)
        own('min-' + a, '0px')
      } else own('align-self', 'stretch')
    }
    if (axis && mode !== 'Fill') css[axis] = mode === 'Hug' ? 'fit-content' : size + 'px'
    if (axis && also !== undefined) css[axis === 'width' ? 'height' : 'width'] = also + 'px'
    const record = Object.entries(original)
      .map(([k, v]) => (v === null ? k : k + '=' + v))
      .join(';')
    if (fill.length || old)
      next.set(item, fill.length ? prefix + '1 ' + fill.join(',') + '|' + record : null)
    return css
  }
  // The selected layers in source order when one frame can hold them: movable
  // neighbours inside a board.
  function wrappable(w) {
    const paths = [...w.session.selection()].sort((a, b) => a.at(-1) - b.at(-1))
    if (!paths.length) return
    const parent = paths[0].slice(0, -1)
    if (
      !parent.length ||
      paths.some(p => String(p.slice(0, -1)) !== String(parent) || locked(w, p))
    )
      return
    const items = paths.map(p => lookup(w, p))
    if (items.some(i => i.instancePath)) return
    const html = w.view.html
    if (
      items.some(
        (item, i) =>
          i > 0 &&
          html
            .slice(
              items[i - 1].node.sourceCodeLocation.endOffset,
              item.node.sourceCodeLocation.startOffset,
            )
            .trim(),
      )
    )
      return
    return items
  }
  function wrap(w) {
    const items = wrappable(w)
    if (!items) return
    const html = w.view.html,
      start = items[0].node.sourceCodeLocation.startOffset,
      end = items.at(-1).node.sourceCodeLocation.endOffset
    const edits = items.flatMap(item =>
      authored(item, 'position') === 'absolute' ? styles(html, item, { position: 'static' }) : [],
    )
    const content = patch(
      html.slice(start, end),
      edits.map(e => ({ ...e, start: e.start - start, end: e.end - start })),
    )
    const text =
      '<div title="Frame" style="display:flex;position:relative;width:fit-content;height:fit-content">' +
      content +
      '</div>'
    w.session.apply(html, [{ start, end, text }], [items[0].path])
  }

  /* ── workspace/pictures ── */

  // The file holds a picture as it came. A large one is encoded again, in
  // place of slowing down every edit and save: WebP, or what the browser has.
  async function picturesRead(file) {
    const bitmap = await createImageBitmap(file),
      { width, height } = bitmap
    const known = embedded.test(file.type)
    let blob = file
    if (!known || (file.size > 1e6 && file.type !== 'image/gif')) {
      const scale = Math.min(1, 4096 / Math.max(width, height))
      const canvas = new OffscreenCanvas(
        Math.max(1, Math.round(width * scale)),
        Math.max(1, Math.round(height * scale)),
      )
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      for (const type of ['image/webp', file.type === 'image/jpeg' ? file.type : 'image/png']) {
        const next = await canvas.convertToBlob({ type, quality: 0.9 })
        if (next.type === type && (!known || next.size < blob.size)) {
          blob = next
          break
        }
      }
    }
    bitmap.close()
    const url = await new Promise((done, fail) => {
      const reader = new FileReader()
      reader.onload = () => done(reader.result)
      reader.onerror = () => fail(reader.error)
      reader.readAsDataURL(blob)
    })
    // Browsers call a picture without a file image.png.
    const name = file.name?.replace(/\.\w+$/, '')
    return { url, width, height, name: !name || name === 'image' ? 'Image' : name }
  }
  const picturesLayer = (p, place, rest = '') =>
    '<div title="' +
    escapeAttribute(p.name) +
    '" style="' +
    place +
    'width:' +
    p.width +
    'px;height:' +
    p.height +
    'px;background-size:cover;background-position:center;background-image:url(' +
    p.url +
    ')"' +
    rest +
    '></div>'

  // Pastes pictures as layers with an image fill, in one undo step: into the
  // selected frame, else beside the selected layer, else into the board in the
  // middle of the view, else as boards on the empty canvas.
  async function pastePictures(w, files) {
    const { session } = w,
      before = session.read(),
      paths = session.selection()
    const list = await Promise.all(files.map(picturesRead))
    if (editingBlocked(w) || before !== session.read() || paths !== session.selection()) return
    const item = paths.length ? lookup(w, paths.at(-1)) : undefined,
      own = item && (item.instancePath ?? item.path)
    if (own && locked(w, own)) throw Error('Locked layer')
    const used = toolsNames(w, 'title')
    for (const p of list) p.name = unused(used, p.name)
    const host = w.shell.querySelector('.canvas'),
      view = host.getBoundingClientRect()
    const x = view.x + view.width / 2,
      y = view.y + view.height / 2,
      board = w.boardAt(x, y)?.item.path
    const beside = own && own.length > 1 && !accepts(w, own) ? own : undefined
    const parent = beside ? beside.slice(0, -1) : [own, board].find(p => p && accepts(w, p))
    if (!parent) {
      const surface = host.querySelector('.surface').getBoundingClientRect()
      // A board that takes no layer stands in the middle: go where a new board goes.
      const free = board && spot(w)
      let left = free ? free.x : Math.round((x - surface.x) / w.zoom - rowWidth(list) / 2)
      commit(
        w,
        list.map(p => {
          const top = free ? free.y : Math.round((y - surface.y) / w.zoom - p.height / 2)
          const html = picturesLayer(
            p,
            'position:relative;',
            board && !free ? '' : ' x="' + digits(left) + '" y="' + digits(top) + '"',
          )
          left += p.width + gap
          return { kind: 'insert', parent: [], html }
        }),
        { select: [] },
      )
      return
    }
    const el = w.element(parent),
      root = w.element(parent.slice(0, 1)),
      css = el.ownerDocument.defaultView.getComputedStyle(el)
    // The middle of what the view shows of the frame.
    const r = w.box(parent),
      clip = (low, high, from, to) =>
        Math.max(low, from) < Math.min(high, to)
          ? (Math.max(low, from) + Math.min(high, to)) / 2
          : (low + high) / 2
    const middle = w.screenToLocal(
      parent,
      clip(r.left, r.right, view.left, view.right),
      clip(r.top, r.bottom, view.top, view.bottom),
    )
    const within = (value, from, space) => Math.round(Math.max(from, Math.min(from + space, value)))
    const ops = flow =>
      list.map((p, i) => {
        // Never larger than the frame. One in the flow may still grow: the board's size counts.
        const room = flow ? root : el
        const scale = Math.min(
          1,
          (room.clientWidth || p.width) / p.width,
          (room.clientHeight || p.height) / p.height,
        )
        const width = Math.max(1, Math.round(p.width * scale)),
          height = Math.max(1, Math.round(p.height * scale))
        return {
          kind: 'insert',
          parent,
          after: beside,
          html: picturesLayer(
            { ...p, width, height },
            flow
              ? 'position:relative;flex-shrink:0;'
              : 'position:absolute;left:' +
                  within(middle.x - width / 2 + 20 * i, el.scrollLeft, el.clientWidth - width) +
                  'px;top:' +
                  within(middle.y - height / 2 + 20 * i, el.scrollTop, el.clientHeight - height) +
                  'px;',
          ),
        }
      })
    // In the flow of auto layout while there is room, else on top of it: a full
    // frame would push the picture out of the board.
    let flow = css.display.endsWith('flex')
    if (flow) {
      w.live.play(ops(true))
      flow = [el, root].every(
        e => e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight,
      )
      w.live.undo()
    }
    commit(
      w,
      flow || css.position !== 'static'
        ? ops(flow)
        : [...ops(flow), { kind: 'style', path: parent, property: 'position', value: 'relative' }],
      { select: [] },
    )
  }

  /* ── workspace/clipboard ── */

  // Parse offsets without resolving external references until session.apply
  // validates the combined document. `top` says the layers become boards;
  // null leaves their place to the caller. `place` gives every such board a
  // position, also in a file that places none.
  function prepare(w, html, top = false, place = false) {
    const roots = fragment(html)
    // A mark of the encoding belongs to a file, not in the middle of one.
    if (html.startsWith('\uFEFF') || !roots.length || roots.some(n => !('tagName' in n)))
      throw Error('Expected layers')
    const used = toolsNames(w, 'id')
    const ids = new Map()
    const edits = []
    function visit(nodes, key) {
      for (const node of nodes) {
        if (!('tagName' in node)) continue
        const value = node.attrs.find(a => a.name === key)?.value
        if (value !== undefined) {
          if (key === 'id') {
            if (ids.has(value)) throw Error('Duplicate ID')
            ids.set(value, unused(used, value, '-'))
          }
          const next = ids.get(value)
          if (next && next !== value) {
            const loc = node.sourceCodeLocation.attrs[key]
            edits.push({
              start: loc.startOffset,
              end: loc.endOffset,
              text: key + '="' + escapeAttribute(next) + '"',
            })
          }
        }
        visit(kids(node), key)
      }
    }
    visit(roots, 'id')
    visit(roots, 'component')
    // A place on the canvas does not travel with a layer. In a file that
    // places boards a new board gets one, written here as 0 and set by `run`
    // once the board stands among the others.
    const placed = !!top && (place || !!spot(w))
    for (const node of roots) {
      if (top === null || !('tagName' in node) || node.tagName !== 'div') continue
      const loc = node.sourceCodeLocation
      let add = ''
      for (const key of ['x', 'y']) {
        const old = loc.attrs?.[key],
          text = placed ? key + '="0"' : ''
        if (!old) add += text && ' ' + text
        else
          edits.push({
            start: text ? old.startOffset : html.slice(0, old.startOffset).trimEnd().length,
            end: old.endOffset,
            text,
          })
      }
      if (add)
        edits.push({
          start: loc.startTag.endOffset - 1,
          end: loc.startTag.endOffset - 1,
          text: add,
        })
    }
    return {
      text: patch(html, edits),
      count: roots.length,
      placed,
      layers: roots.every(n => 'tagName' in n && !['style', 'template'].includes(n.tagName)),
    }
  }

  function clipboard(w) {
    const { session } = w
    // Embedders can supply a document-local transport without changing
    // the browser clipboard for other editors on the page.
    const transport = () => w.shell.clipboard ?? navigator.clipboard
    let disposed = false
    // The last duplicate: each layer's path and its duplicate's, and what the
    // file looked like then. A repeat needs the file to be that one still, but
    // for where the duplicates stand.
    let prior
    const px = (path, name) => {
      const value = lookup(w, path)?.styles.find(d => d.property === name)?.value
      return value?.endsWith('px') ? parseFloat(value) : NaN
    }
    // The source around the layers, then each layer without its place.
    function file(paths) {
      const html = session.read(),
        items = paths.map(p => lookup(w, p))
      if (items.some(i => !i || !('tagName' in i.node))) return
      const ranges = items
        .map(i => sourceOf(i).node.sourceCodeLocation)
        .sort((a, b) => a.startOffset - b.startOffset)
      let rest = '',
        cursor = 0
      const own = ranges.map(r => {
        rest += html.slice(cursor, r.startOffset)
        cursor = r.endOffset
        return html.slice(r.startOffset, r.endOffset).replace(/\b(left|top):[^;"]*;?/g, '')
      })
      return [rest + html.slice(cursor), ...own].join('\0')
    }
    const remember = (from, to) => {
      const now = file(to)
      prior = now === undefined ? undefined : { from, to, file: now }
    }
    // Cmd/Ctrl+D on the last duplicate, moved since: the next one goes as far again.
    function repeat(paths) {
      const last = prior
      if (
        !last ||
        paths.length !== last.to.length ||
        last.to.some(p => !paths.some(q => q.join() === p.join())) ||
        file(last.to) !== last.file
      )
        return false
      const ops = last.to.flatMap((to, i) => {
        const moves = ['left', 'top'].flatMap(name => {
          const at = px(to, name),
            delta = at - px(last.from[i], name)
          return delta
            ? [
                {
                  kind: 'style',
                  path: to,
                  property: name,
                  value: Math.round((at + delta) * 1000) / 1000 + 'px',
                },
              ]
            : []
        })
        return moves.length ? [{ kind: 'copy', path: to }, ...moves] : []
      })
      // Every layer moved, or it is a plain duplicate.
      if (ops.filter(o => o.kind === 'copy').length !== last.to.length || !commit(w, ops))
        return false
      // A duplicate stands right after its layer.
      const next = session.selection()
      remember(
        next.map(p => [...p.slice(0, -1), p.at(-1) - 1]),
        next,
      )
      return true
    }
    // Paste with nothing selected lands at the centre of the view: in the board
    // there, or as new boards on the empty canvas. One undo step either way.
    function centred(before, data) {
      const host = w.shell.querySelector('.canvas'),
        surface = host.querySelector('.surface').getBoundingClientRect()
      const view = host.getBoundingClientRect(),
        cx = view.x + host.clientLeft + host.clientWidth / 2,
        cy = view.y + host.clientTop + host.clientHeight / 2
      const merge = 'centre ' + before.length
      const b = w.boardAt(cx, cy)
      if (!b) {
        const { text, count, placed } = prepare(w, data, true, true)
        const index = w.view.roots.length
        const next = Array.from({ length: count }, (_, i) => [index + i])
        session.apply(before, [insertAt(before.length, text)], next, merge)
        if (!placed) return true
        // Side by side, 64 px apart, and the row's centre is the view's.
        const boards = next.flatMap(p => {
          const item = lookup(w, p)
          return item && attr(item, 'x') !== undefined
            ? { item, width: px(p, 'width') || 640, height: px(p, 'height') || 480 }
            : []
        })
        let x = (cx - surface.x) / w.zoom - rowWidth(boards) / 2
        session.apply(
          session.read(),
          boards.flatMap(({ item, width, height }) => {
            const edits = [
              attribute(item, 'x', digits(Math.round(x))),
              attribute(item, 'y', digits(Math.round((cy - surface.y) / w.zoom - height / 2))),
            ]
            x += width + gap
            return edits
          }),
          next,
          merge,
        )
        return true
      }
      const parent = b.item.path
      // A text or an instance at the top level holds no layers, and a locked board takes none.
      if (
        !('tagName' in b.item.node) ||
        b.item.node.tagName !== 'div' ||
        b.item.instancePath ||
        locked(w, parent)
      )
        return false
      const { text, layers } = prepare(w, data)
      // A style sheet or a component is no layer of a board.
      if (!layers) return false
      if (!commit(w, [{ kind: 'insert', html: text, parent }], { select: [], merge })) return true
      // The board is drawn again with the layers in it.
      const drawn = w.element(parent)
      if (
        !drawn ||
        drawn.ownerDocument.defaultView.getComputedStyle(drawn).display.includes('flex')
      )
        return true
      // Free layers keep their places among themselves. An instance cannot move freely.
      const paths = session.selection().filter(p => !lookup(w, p)?.instancePath)
      const moves = (dx, dy) =>
        paths.flatMap(path => [
          { kind: 'style', path, property: 'position', value: 'absolute' },
          {
            kind: 'style',
            path,
            property: 'left',
            value: Math.round(((px(path, 'left') || 0) + dx) * 1000) / 1000 + 'px',
          },
          {
            kind: 'style',
            path,
            property: 'top',
            value: Math.round(((px(path, 'top') || 0) + dy) * 1000) / 1000 + 'px',
          },
          { kind: 'style', path, property: 'right', value: null },
          { kind: 'style', path, property: 'bottom', value: null },
        ])
      w.live.play(moves(0, 0))
      const boxes = paths.flatMap(p => w.box(p) ?? [])
      w.live.undo()
      if (!boxes.length) return true
      const left = Math.min(...boxes.map(r => r.left)),
        top = Math.min(...boxes.map(r => r.top))
      const right = Math.max(...boxes.map(r => r.right)),
        bottom = Math.max(...boxes.map(r => r.bottom))
      commit(
        w,
        moves(
          Math.round((cx - (left + right) / 2) / w.zoom),
          Math.round((cy - (top + bottom) / 2) / w.zoom),
        ),
        { merge },
      )
      return true
    }
    async function run(key, given) {
      const paths = session.selection(),
        before = session.read()
      const items = paths
        .filter(p => !paths.some(q => q.length < p.length && q.every((n, i) => p[i] === n)))
        .map(p => lookup(w, p))
        .filter(
          i =>
            i &&
            'tagName' in i.node &&
            (!i.instancePath || i.instancePath.length === i.path.length),
        )
        .map(sourceOf)
        .sort(
          (a, b) => a.node.sourceCodeLocation.startOffset - b.node.sourceCodeLocation.startOffset,
        )
      if (key === 'a') {
        const parent = paths.at(-1)?.slice(0, -1) ?? []
        session.select(
          (lookup(w, parent)?.children ?? w.view.roots)
            .filter(i => 'tagName' in i.node && !['style', 'template'].includes(i.node.tagName))
            .map(i => i.path),
        )
        return
      }
      if (items.some(item => locked(w, item.path))) throw Error('Locked layer')
      if (!items.length && key !== 'v') return
      if (key === 'd' && repeat(paths)) return
      const ranges = items.map(i => {
        const loc = i.node.sourceCodeLocation
        return { start: loc.startOffset, end: loc.endOffset, text: '' }
      })
      const html = ranges.map(r => before.slice(r.start, r.end)).join('')
      const stale = () =>
        disposed || paths !== session.selection() || before !== session.read() || editingBlocked(w)
      if (key === 'c' || key === 'x') {
        await transport().writeText(html)
        if (key === 'c' || stale()) return
      }
      if (key === 'v' || key === 'd') {
        const data = key === 'v' ? (given ?? (await transport().readText())) : html
        if (stale()) return
        if (key === 'v' && !paths.length && centred(before, data)) {
          prior = undefined
          return
        }
        const last = items.at(-1)
        const parent = last?.path.slice(0, -1) ?? []
        const { text, count, placed } = prepare(w, data, !parent.length)
        const index = last ? last.path.at(-1) + 1 : w.view.roots.length
        const next = Array.from({ length: count }, (_, i) => [...parent, index + i])
        // Both changes are one undo step. The source grows, so no two share a name.
        const merge = placed ? 'boards ' + before.length : undefined
        session.apply(before, [insertAt(ranges.at(-1)?.end ?? before.length, text)], next, merge)
        if (placed)
          session.apply(
            session.read(),
            boardsArrange(w, i => i.path[0] >= index && i.path[0] < index + count).flatMap(p => [
              attribute(p.item, 'x', p.x),
              attribute(p.item, 'y', p.y),
            ]),
            next,
            merge,
          )
        if (
          key === 'd' &&
          items.length === paths.length &&
          items.every(i => i.path.slice(0, -1).join() === parent.join())
        )
          remember(
            items.map(i => i.path),
            next,
          )
        else prior = undefined
      } else session.apply(before, ranges)
    }
    const attempt = job =>
      void job.catch(() => {
        if (!disposed && !editingBlocked(w))
          w.shell.querySelector('output').textContent = 'Layer operation rejected'
      })
    const paste = (files, text) => (files.length ? pastePictures(w, files) : run('v', text))
    // The menu sends no such event: ask the clipboard itself.
    async function request() {
      const files = []
      let text = ''
      for (const item of await transport().read()) {
        const type = item.types.find(t => t.startsWith('image/'))
        if (type) files.push(await item.getType(type))
        else if (item.types.includes('text/plain'))
          text += await (await item.getType('text/plain')).text()
      }
      await paste(files, text)
    }
    let press = new AbortController()
    const stop = w.register(10, ({ event: e }) => {
      if (editingBlocked(w) || !('key' in e) || e.type !== 'keydown' || e.isComposing || e.altKey)
        return false
      const key = e.key.toLowerCase()
      if (
        !(e.ctrlKey || e.metaKey ? ['a', 'c', 'x', 'v', 'd'] : ['backspace', 'delete']).includes(
          key,
        )
      )
        return false
      // With these keys the browser sends a paste event of its own, also with
      // copied files. Firefox sends it to the field used last: that it follows
      // this press says it is ours, and any other press ends the wait.
      if (key === 'v' && e.isTrusted && (/^Mac/.test(navigator.platform) ? e.metaKey : e.ctrlKey)) {
        press.abort()
        press = new AbortController()
        const doc = e.target.ownerDocument,
          wait = { capture: true, signal: press.signal }
        doc.addEventListener(
          'paste',
          event => {
            press.abort()
            event.preventDefault()
            attempt(
              paste(
                [...(event.clipboardData?.files ?? [])].filter(f => f.type.startsWith('image/')),
              ),
            )
          },
          wait,
        )
        for (const type of ['keydown', 'pointerdown'])
          doc.addEventListener(type, () => press.abort(), wait)
        return true
      }
      e.preventDefault()
      attempt(key === 'v' && transport().read ? request() : run(key))
      return true
    })
    return () => {
      disposed = true
      press.abort()
      stop()
    }
  }

  /* ── source/effects ── */

  // A layer's effects are plain CSS, docs/figma-ui/effects.md says which. What
  // is hidden has no CSS: a record keeps it with its place in the list.
  // Figma's numbers; the colour is #rrggbb or #rrggbbaa.
  // What a shadow falls from, its angle on the board and its even border.
  const effectNote = 'artboard-effects/1'
  const signed = '-?' + number
  const effectsEntry = `\\d+ (?:inner|drop|blur|backdrop) ${signed} ${signed} ${number} ${signed} #(?:[\\da-fA-F]{2}){3,4}`
  notes.set(effectNote, RegExp(`^${effectsEntry}(?:\\|${effectsEntry})*$`))

  const px = n => round(n) + 'px'
  // Two decimals hide what turning back and forth leaves. Adding 0 makes -0 a 0.
  const short = n => Math.round(n * 100) / 100 + 0

  function hostOf(view, path, changes = {}) {
    let item = view.roots[path[0]],
      tilt = 0
    const angle = (value = '0') => {
      tilt += parseFloat(value)
    }
    for (const index of path.slice(1)) {
      angle(authored(item, 'rotate'))
      item = item.children[index]
    }
    const variables = resolved(item)?.styles
    const css = new Map(item.styles.map(d => [d.property, variables?.get(d.property) ?? d.value]))
    // A change wins over every declaration that stands there.
    for (const [key, value] of Object.entries(changes)) {
      css.delete(key)
      if (value !== null) css.set(key, value)
    }
    angle(css.get('rotate'))
    // A border without a width is 3 px, which CSS calls medium.
    let width = '3',
      line = 'none'
    for (const [key, value] of css) {
      if (key === 'border') [width, line = 'none'] = value.replace('none', '3 none').split(/\s+/)
      if (key === 'border-width') width = value
      if (key === 'border-style') line = value
    }
    const sides = line === 'none' ? [0] : width.split(/\s+/).map(parseFloat)
    const filled =
      !/^(?:transparent|#...0|#.{6}00)$/.test(css.get('background-color') ?? 'transparent') ||
      (css.get('background-image') ?? 'none') !== 'none' ||
      sides.some(n => n > 0)
    return {
      on:
        'tagName' in item.node && item.node.tagName === 'span'
          ? 'text'
          : !filled && item.children.some(c => 'tagName' in c.node)
            ? 'children'
            : 'box',
      tilt,
      border: sides.every(n => n === sides[0]) ? sides[0] : 0,
    }
  }

  // `own` is the layer's colour, which currentColor stands for.
  function hex(color, own = 'black') {
    if (color === 'currentColor') return hex(own)
    if (color[0] === '#')
      return (color.length < 6 ? color.replace(/\w/g, '$&$&') : color).toLowerCase()
    const context = document.createElement('canvas').getContext('2d')
    context.fillStyle = color
    // Only transparent has no hex there.
    return context.fillStyle[0] === '#' ? context.fillStyle : '#00000000'
  }

  // Shadows in their own order, then the layer blur, then the background blur.
  const rank = e => ['blur', 'backdrop'].indexOf(e.kind)
  const sorted = effects => effects.sort((a, b) => rank(a) - rank(b))

  // Topmost first.
  function readEffects(item, { tilt, border }) {
    // The blur of a filter is half of Figma's.
    function shadow(text, scale = 1) {
      const parts = text.trim().split(/\s+/),
        inner = parts[0] === 'inset'
      if (inner) parts.shift()
      const color = hex(parts.pop(), resolved(item)?.styles.get('color') ?? authored(item, 'color'))
      const [left, top, blur = 0, spread = 0] = parts.map(parseFloat),
        { x, y } = turn(tilt, left, top)
      return {
        kind: inner ? 'inner' : 'drop',
        x: short(x),
        y: short(y),
        blur: short(blur * scale),
        spread: short(spread + (inner ? border : 0)),
        color,
      }
    }
    const effects = ['box-shadow', 'text-shadow'].flatMap(key => {
      const value = authored(item, key) ?? 'none'
      return value === 'none' ? [] : value.split(',').map(text => shadow(text))
    })
    for (const key of ['filter', 'backdrop-filter'])
      for (const [, name, text] of (authored(item, key) ?? '').matchAll(/([a-z-]+)\(([^)]*)/g))
        effects.push(
          name === 'blur'
            ? {
                kind: key === 'filter' ? 'blur' : 'backdrop',
                x: 0,
                y: 0,
                blur: short(parseFloat(text) * 2),
                spread: 0,
                color: '#000000',
              }
            : shadow(text, 2),
        )
    const [note, more] = noted(item.children, effectNote)
    if (note && !more)
      for (const text of note.value.split('|')) {
        const [index, kind, x, y, blur, spread, color] = text.split(' ')
        effects.splice(+index, 0, {
          kind: kind,
          x: +x,
          y: +y,
          blur: +blur,
          spread: +spread,
          color,
          hidden: true,
        })
      }
    return sorted(effects)
  }

  // Every key is there; null takes a declaration or the record away.
  function writeEffects(effects, { on, tilt, border }) {
    const box = [],
      text = [],
      filter = [],
      backdrop = [],
      hidden = []
    effects.forEach((e, index) => {
      const { kind, blur, spread, color } = e,
        inner = kind === 'inner'
      if (e.hidden || (inner && on !== 'box'))
        hidden.push([index, kind, e.x, e.y, blur, spread, color].join(' '))
      else if (kind === 'blur') filter.push(`blur(${px(blur / 2)})`)
      else if (kind === 'backdrop') backdrop.push(`blur(${px(blur / 2)})`)
      else {
        // CSS turns a shadow with its layer, Figma does not. CSS measures an
        // inner shadow from inside the border, Figma from the outer edge.
        const { x, y } = turn(-tilt, e.x, e.y),
          at = px(x) + ' ' + px(y)
        if (on === 'box')
          box.push(
            `${inner ? 'inset ' : ''}${at} ${px(blur)} ${px(spread - (inner ? border : 0))} ${color}`,
          )
        else if (on === 'text') text.push(`${at} ${px(blur)} ${color}`)
        else filter.push(`drop-shadow(${at} ${px(blur / 2)} ${color})`)
      }
    })
    return {
      'box-shadow': box.join(', ') || null,
      'text-shadow': text.join(', ') || null,
      filter: filter.join(' ') || null,
      'backdrop-filter': backdrop.join(' ') || null,
      [effectNote]: hidden.join('|') || null,
    }
  }

  // The effect rewrites that a changed angle, border or fill needs, also for
  // the layers inside a turned one. An instance keeps what its main says.
  function follow(view, ops) {
    const changed = new Map()
    for (const op of ops)
      if (op.kind === 'style' && /^(?:rotate|border|background)/.test(op.property)) {
        const key = op.path.join()
        changed.set(key, { ...changed.get(key), [op.property]: op.value })
      }
    const plans = new Map()
    // `by` is what the layers around this one turn by.
    function visit(item, by) {
      if (!('tagName' in item.node) || item.instancePath) return
      const own = changed.get(item.path.join())
      if (own || by) {
        const was = hostOf(view, item.path),
          now = hostOf(view, item.path, own)
        now.tilt += by
        by = now.tilt - was.tilt
        const effects = readEffects(item, was)
        const before = writeEffects(effects, was),
          after = writeEffects(effects, now)
        // What the change does not touch keeps the bytes it has.
        if (Object.keys(after).some(key => after[key] !== before[key])) plans.set(item, after)
      }
      for (const child of item.children) visit(child, by)
    }
    if (changed.size) for (const root of view.roots) visit(root, 0)
    return writes(plans)
  }

  /* ── source/ops ── */

  // Every path refers to the tree as it was before the list. A layer lands
  // at the start of `before`, else right after `after`, else at the end of
  // its parent.

  // A mark follows one element start into the text being built. Its key is
  // the element's source offset, or a negative number for an inserted root.
  // Rank 0 adds text or a layer at a point, 1 replaces a range, 2 is the
  // place a moved or copied layer had.

  function starts(nodes, out = []) {
    for (const node of nodes)
      if ('tagName' in node) {
        out.push(node.sourceCodeLocation?.startOffset ?? -1)
        starts(kids(node), out)
      }
    return out
  }

  function plan(view, ops, records, rename = s => s) {
    const { html } = view
    function find(path) {
      let children = view.roots,
        item
      for (const index of path) {
        item = children[index]
        if (!item) return
        children = item.children
      }
      return item
    }
    function source(path) {
      const item = find(path)
      if (!item || !('tagName' in item.node)) throw Error('Invalid path')
      return sourceOf(item)
    }
    const place = item => item.node.sourceCodeLocation
    const close = item => place(item).endTag.startOffset
    const destination = ({ parent, before, after }) =>
      before
        ? place(source(before)).startOffset
        : after
          ? place(source(after)).endOffset
          : parent.length
            ? close(source(parent))
            : html.length

    const steps = [],
      layers = new Map()
    const css = new Map(),
      attrs = new Map()
    const keys = [],
      nested = []
    const add = (map, item, key, value) => {
      const changes = map.get(item) ?? {}
      changes[key] = value
      map.set(item, changes)
    }
    function layer(path) {
      const { startOffset: start, endOffset: end } = place(source(path))
      const value = layers.get(start) ?? { start, end }
      if (!layers.has(start)) steps.push({ at: start, end, rank: 2, layer: value })
      layers.set(start, value)
      return value
    }
    const edit = e => steps.push({ at: e.start, end: e.end, rank: 1, text: e.text })
    // Writes a record in the place of the old ones. Without one it goes to the
    // last position, which keeps the element's child paths stable.
    function record(item, old, text) {
      const comment = text === null ? '' : '<!--' + text + '-->'
      old.forEach((node, i) => {
        const { startOffset: start, endOffset: end } = node.sourceCodeLocation
        edit({ start, end, text: i ? '' : comment })
      })
      if (comment && !old.length) edit(insertAt(item ? close(item) : html.length, comment))
    }
    for (const op of ops) {
      if (op.kind === 'style') {
        if (!op.live) add(css, source(op.path), op.property, op.value)
      } else if (op.kind === 'attr') add(attrs, source(op.path), op.name, op.value)
      else if (op.kind === 'note') {
        const item = op.path.length ? source(op.path) : undefined,
          old = noted(item?.children ?? view.roots, op.name)
        // Two records count as none: taking one away leaves them, a new one
        // takes the place of both.
        if (op.value !== null || old.length === 1)
          record(
            item,
            old.map(n => n.node),
            op.value && op.name + ' ' + op.value,
          )
      } else if (op.kind === 'insert') {
        const at = destination(op)
        const marks = fragment(op.html).flatMap(node => {
          if (!('tagName' in node) || !node.sourceCodeLocation) return []
          keys.push(-keys.length - 1)
          return [[keys.at(-1), node.sourceCodeLocation.startOffset]]
        })
        steps.push({ at, end: at, rank: 0, text: op.html, marks })
      } else {
        const value = layer(op.path)
        if (op.kind === 'copy') {
          // Without a move the duplicate lands right after the layer. A move
          // later in the list takes this step over.
          if (!value.copy && !value.moved)
            steps.push({ at: value.end, end: value.end, rank: 0, layer: value })
          value.copy = true
        } else {
          const at = destination(op)
          const old = steps.find(s => s.rank === 0 && s.layer === value)
          if (old) old.at = old.end = at
          else steps.push({ at, end: at, rank: 0, layer: value })
          value.moved = true
          // x and y on an instance are its properties, not a place.
          const item = source(op.path)
          if (op.parent.length && item.node.tagName === 'div') nested.push(item)
        }
      }
    }
    for (const [item, changes] of css) styles(html, item, changes).forEach(edit)
    // Only a board has a place: a layer that goes under a parent loses it.
    for (const item of nested)
      for (const key of ['x', 'y']) {
        if (attr(item, key) !== undefined) add(attrs, item, key, null)
        else delete attrs.get(item)?.[key]
      }
    for (const [item, changes] of attrs)
      for (const key in changes) {
        const e = attribute(item, key, changes[key])
        // A place leaves with the space in front of it.
        if (nested.includes(item) && e.end > e.start && !e.text)
          e.start = html.slice(0, e.start).trimEnd().length
        edit(e)
      }
    // Fill records, as layout's apply writes them.
    for (const [item, text] of records ?? []) {
      const old = owner(item)?.record
      record(item, old ? [old.node] : [], text)
    }
    // A stable sort keeps list order among steps of one rank at one offset.
    steps.sort((a, b) => a.at - b.at || a.rank - b.rank)
    const elements = [
      ...new Set(
        [...walk(view.roots)]
          .filter(i => 'tagName' in i.node)
          .map(i => place(sourceOf(i)).startOffset),
      ),
    ]

    // The text of a source range with the steps inside it played. A layer's
    // own range excludes its two ends: what lands there is a sibling.
    function render(from, to, self) {
      let text = '',
        cursor = from
      const marks = [],
        edits = []
      const take = end => {
        for (const s of elements)
          if (s >= cursor && s < end) marks.push([s, text.length + s - cursor])
        text += html.slice(cursor, end)
        cursor = end
      }
      for (const step of steps) {
        // Steps inside a range already passed belong to the layer that left.
        if (step.at < cursor || (self && (step.at <= from || step.at >= to))) continue
        take(step.at)
        let added = ''
        if (step.rank === 2) {
          // The original of a copy stays as it is, bytes and all.
          if (step.layer.copy) {
            text += html.slice(step.at, step.end)
            cursor = step.end
            continue
          }
        } else {
          const piece = step.layer ? duplicate(step.layer) : step
          for (const [key, at] of piece.marks ?? []) marks.push([key, text.length + at])
          added = piece.text
        }
        text += added
        cursor = step.end
        const last = edits.at(-1)
        if (last?.start === step.at) {
          last.text += added
          last.end = step.end
        } else edits.push({ start: step.at, end: step.end, text: added })
      }
      take(to)
      return { text, marks, edits }
    }
    function duplicate(value) {
      value.done = true
      const piece = render(value.start, value.end, value)
      if (!value.copy) return piece
      const text = rename(piece.text)
      if (text === piece.text) return piece
      // A rename changes attribute values, never the tree: the nth element
      // of one text is the nth of the other.
      const before = starts(fragment(piece.text)),
        after = starts(fragment(text))
      const marks =
        before.length === after.length
          ? piece.marks.map(([key, at]) => [key, after[before.indexOf(at)] ?? at])
          : piece.marks
      return { text, marks }
    }
    const result = render(0, html.length)
    // A layer nobody reached has its destination inside itself, or inside a
    // layer that goes into it.
    for (const value of layers.values()) if (!value.done) throw Error('Invalid move')
    const edits =
      result.text === html ? [] : result.edits.filter(e => html.slice(e.start, e.end) !== e.text)

    // Paths in the result, by element start, counted as the projection does.
    const paths = new Map()
    function index(nodes, parent) {
      nodes.forEach((node, i) => {
        if (!('tagName' in node)) return
        const path = [...parent, i]
        if (node.sourceCodeLocation) paths.set(node.sourceCodeLocation.startOffset, path)
        index(kids(node), path)
      })
    }
    index(fragment(result.text), [])
    const where = new Map(result.marks)
    const at = key => paths.get(where.get(key) ?? -1)
    function map(path) {
      const item = find(path)
      if (!item) return
      // Inside an instance the layer keeps its place under the instance.
      const outer = item.instancePath
      if (outer && outer.length < path.length) {
        const base = map(outer)
        return base && [...base, ...path.slice(outer.length)]
      }
      return at(place(sourceOf(item)).startOffset)
    }
    return {
      edits,
      html: result.text,
      map,
      inserted: keys.flatMap(key => {
        const path = at(key)
        return path ? [path] : []
      }),
    }
  }

  function commit(w, ops, options = {}) {
    const planned = plan(
      w.view,
      [...ops, ...follow(w.view, ops)],
      options.records,
      html => prepare(w, html, null).text,
    )
    if (!planned.edits.length) return false
    const selection = (options.select ?? w.session.selection()).flatMap(path => {
      const next = planned.map(path)
      return next ? [next] : []
    })
    w.session.apply(w.view.html, planned.edits, [...selection, ...planned.inserted], options.merge)
    return true
  }

  /* ── canvas/snapping ── */

  // All geometry and tolerances here are in viewport pixels.
  function snap(start, size, targets, vertical, edge = 0) {
    let delta = 5,
      guide
    for (const r of targets) {
      const base = vertical ? r.y : r.x,
        length = vertical ? r.height : r.width
      for (const fraction of [0, 0.5, 1]) {
        const line = base + fraction * length
        for (const anchor of edge ? [edge < 0 ? 0 : 1] : [0, 0.5, 1]) {
          const gap = line - (start + anchor * size)
          if (Math.abs(gap) <= 4 && Math.abs(gap) < Math.abs(delta)) {
            delta = gap
            guide = line
          }
        }
      }
    }
    return { delta: guide === undefined ? 0 : delta, guide }
  }

  // Equal spacing: the layers that share a row (or a column, with `vertical`)
  // with the rectangle, and the nearest move of at most 4 px that makes its
  // gap to a neighbour equal to a gap between two of them. `gaps` are the
  // equal gaps, the new one last.
  function spacing(rect, targets, vertical) {
    const lo = vertical ? 'x' : 'y',
      hi = vertical ? 'right' : 'bottom',
      from = vertical ? 'y' : 'x',
      to = vertical ? 'bottom' : 'right'
    const row = targets
      .filter(t => t[lo] < rect[hi] && t[hi] > rect[lo])
      .sort((a, b) => a[from] - b[from])
    const mid = rect[from] + (rect[to] - rect[from]) / 2
    const at = row.findIndex(t => t[from] + (t[to] - t[from]) / 2 > mid),
      index = at < 0 ? row.length : at
    const prev = row[index - 1],
      next = row[index]
    const gap = (a, b) =>
      vertical
        ? new DOMRect(rect.x, a, rect.width, b - a)
        : new DOMRect(a, rect.y, b - a, rect.height)
    let best
    const offer = (delta, gaps) => {
      if (Math.abs(delta) <= 4 && (!best || Math.abs(delta) < Math.abs(best.delta)))
        best = { delta, gaps: gaps() }
    }
    for (let i = 1; i < row.length; i++) {
      if (i === index) continue
      const a = row[i - 1][to],
        b = row[i][from],
        size = b - a
      if (size <= 0) continue
      if (prev)
        offer(prev[to] + size - rect[from], () => [gap(a, b), gap(prev[to], prev[to] + size)])
      if (next)
        offer(next[from] - size - rect[to], () => [gap(a, b), gap(next[from] - size, next[from])])
    }
    if (prev && next) {
      const size = (next[from] - prev[to] - (rect[to] - rect[from])) / 2
      if (size > 0)
        offer(prev[to] + size - rect[from], () => [
          gap(prev[to], prev[to] + size),
          gap(next[from] - size, next[from]),
        ])
    }
    return best
  }

  const clamp = (value, { min, max }) => Math.max(min, Math.min(max, value))

  function transform(r, dx, dy, handle, targets, limits, e) {
    const u = handle.includes('w') ? -1 : handle.includes('e') ? 1 : 0
    const v = handle.includes('n') ? -1 : handle.includes('s') ? 1 : 0
    const sx = snap(r.x + dx, r.width, targets, false, u)
    const sy = snap(r.y + dy, r.height, targets, true, v)
    if (!handle)
      return {
        rect: new DOMRect(r.x + dx + sx.delta, r.y + dy + sy.delta, r.width, r.height),
        x: sx.guide,
        y: sy.guide,
      }
    const factor = e.altKey ? 2 : 1
    let width = clamp(r.width + u * factor * (dx + sx.delta), limits.width)
    let height = clamp(r.height + v * factor * (dy + sy.delta), limits.height)
    if (e.shiftKey && r.width && r.height) {
      const horizontal = !v || (u && Math.abs(dx / r.width) >= Math.abs(dy / r.height))
      const scale = clamp(horizontal ? width / r.width : height / r.height, {
        min: Math.max(limits.width.min / r.width, limits.height.min / r.height),
        max: Math.min(limits.width.max / r.width, limits.height.max / r.height),
      })
      width = r.width * scale
      height = r.height * scale
    }
    const rect = new DOMRect(
      r.x + (r.width - width) * (e.altKey ? 0.5 : (1 - u) / 2),
      r.y + (r.height - height) * (e.altKey ? 0.5 : (1 - v) / 2),
      width,
      height,
    )
    return {
      rect,
      x: u && (u < 0 ? rect.left : rect.right) === sx.guide ? sx.guide : undefined,
      y: v && (v < 0 ? rect.top : rect.bottom) === sy.guide ? sy.guide : undefined,
    }
  }

  /* ── canvas/resize ── */

  const flexes = (w, path) => {
    const el = w.element(path)
    return el?.ownerDocument.defaultView.getComputedStyle(el)
  }
  // A single layer in the flow of an auto-layout parent: it has handles too.
  function flowing(w, paths) {
    if (paths.length !== 1 || paths[0].length < 2) return
    const l = layer(w, paths[0], true),
      css = flexes(w, paths[0]),
      parent = flexes(w, paths[0].slice(0, -1))
    if (l && css && parent?.display.endsWith('flex') && !/absolute|fixed/.test(css.position))
      return l
  }
  // A double press on an edge of an auto-layout frame hugs along that edge's axis.
  function hug(w, paths, edge) {
    const l = paths.length === 1 ? layer(w, paths[0]) : undefined,
      css = l && flexes(w, l.path)
    if (!l || !css?.display.endsWith('flex')) return false
    const records = new Map(),
      column = !!flexes(w, l.parent)?.flexDirection.startsWith('column')
    return commit(
      w,
      writes(
        new Map([
          [l.item, sizing(l.item, records, column, /[ew]/.test(edge) ? 'width' : 'height', 'Hug')],
        ]),
      ),
      { records },
    )
  }
  // What the padding and the borders take of a size that is written.
  function insets(w, l) {
    const css = flexes(w, l.path)
    const inset = a =>
      css.boxSizing !== 'content-box'
        ? 0
        : (a === 'width' ? ['left', 'right'] : ['top', 'bottom']).reduce(
            (n, side) =>
              n +
              parseFloat(css.getPropertyValue('padding-' + side)) +
              parseFloat(css.getPropertyValue('border-' + side + '-width')),
            0,
          )
    return { width: inset('width'), height: inset('height') }
  }
  // In the flow only the size changes, as the inspector's Fixed writes it:
  // no offset is written, and a handle on the near side grows the layer like the far one.
  // A layer at an angle reads the pointer along its own axes, in whole pixels.
  function sized(w, l, f, handle, x, y) {
    const column = !!flexes(w, l.parent)?.flexDirection.startsWith('column')
    const inner = insets(w, l),
      whole = f.angle ? Math.round : round
    let records = new Map()
    return {
      start() {},
      move(_, cx, cy) {
        records = new Map()
        const d = turn(-f.angle, cx - x, cy - y)
        const size = a => {
          const far = a === 'width' ? 'e' : 's',
            near = a === 'width' ? 'w' : 'n'
          const sign = handle.includes(far) ? 1 : handle.includes(near) ? -1 : 0
          const delta = sign * (a === 'width' ? d.x : d.y)
          const [min, max] = a === 'width' ? [l.minWidth, l.maxWidth] : [l.minHeight, l.maxHeight]
          const next = whole(Math.max(min, Math.min(max, f[a] + delta)) / w.zoom)
          return sign && next !== whole(f[a] / w.zoom)
            ? Math.max(0, round(next - inner[a]))
            : undefined
        }
        const width = size('width'),
          height = size('height')
        if (width === undefined && height === undefined) return []
        return writes(
          new Map([
            [
              l.item,
              width === undefined
                ? sizing(l.item, records, column, 'height', 'Fixed', height)
                : sizing(l.item, records, column, 'width', 'Fixed', width, height),
            ],
          ]),
        )
      },
      records: () => records,
      marks: () => sizeOf(w, l.path),
    }
  }
  // A free layer at an angle resizes along its own axes: the pointer's way is
  // turned into them and today's rules give the size, in whole pixels. Then the
  // layer is played and measured, and moved so that the side across from the
  // handle, or the centre with Alt, stays where it was on screen.
  function angled(w, l, f, handle, x, y) {
    const inner = insets(w, l),
      z = w.zoom
    const limits = {
      width: { min: l.minWidth, max: l.maxWidth },
      height: { min: l.minHeight, max: l.maxHeight },
    }
    const u = handle.includes('w') ? -1 : handle.includes('e') ? 1 : 0,
      v = handle.includes('n') ? -1 : handle.includes('s') ? 1 : 0
    return {
      start() {},
      move(e, cx, cy) {
        const d = turn(-f.angle, cx - x, cy - y)
        const { rect } = transform(
          new DOMRect(0, 0, f.width, f.height),
          d.x,
          d.y,
          handle,
          [],
          limits,
          e,
        )
        const ops = ['width', 'height'].flatMap(a => {
          const next = Math.round(rect[a] / z)
          return next === Math.round(f[a] / z)
            ? []
            : [
                {
                  kind: 'style',
                  path: l.path,
                  property: a,
                  value: Math.max(0, round(next - inner[a])) + 'px',
                },
              ]
        })
        if (!ops.length) return ops
        // The point that stays, from the centre of a box, along the box's axes.
        const held = g => {
          const p = turn(
            g.angle,
            e.altKey ? 0 : (-u * g.width) / 2,
            e.altKey ? 0 : (-v * g.height) / 2,
          )
          return { x: g.cx + p.x, y: g.cy + p.y }
        }
        w.live.play(ops)
        const from = held(f),
          to = held(frameOf(w, l.path) ?? f)
        return [
          ...ops,
          ...l.propose(
            new DOMRect(
              l.rect.x + from.x - to.x,
              l.rect.y + from.y - to.y,
              l.rect.width,
              l.rect.height,
            ),
          ),
        ]
      },
      marks: () => sizeOf(w, l.path),
    }
  }

  function resizing(w, paths, handle, x, y) {
    const items = paths.flatMap(p => layer(w, p, true) ?? [])
    const item = flowing(w, paths)
    const frames = paths.map(p => frameOf(w, p))
    if (item) return frames[0] && sized(w, item, frames[0], handle, x, y)
    if (!movable(w, items)) return
    // Layers at an angle share no axes with their bounding box or with their
    // parent: one resizes along its own, several do not.
    if (items.some(l => askew(w.element(l.path))))
      return items.length === 1 ? angled(w, items[0], frames[0], handle, x, y) : undefined
    if (!items.some(l => l.dependent)) return transforming(w, items, handle, x, y)
    const group = bounds(items)
    // A content-sized layer can refuse the size it was given. Each solve was
    // played and measured, so ask again with what the layers accepted.
    return transforming(w, items, handle, x, y, (solve, limits, event) => {
      const solution = solve()
      // Only constrain axes we actually edited. Native reflow owns the rest.
      const mismatch = ({ plans }, size) =>
        plans.some(
          ({ target, rect }, i) =>
            round(target[size] - items[i].rect[size]) &&
            Math.abs(target[size] - rect[size]) > w.zoom / 64,
        )
      const differs = s => mismatch(s, 'width') || mismatch(s, 'height')
      const fixed = n => ({ min: n, max: n })
      if (!differs(solution)) return solution
      if (event.shiftKey) {
        // Wrapping can change the minimum discontinuously. Find the nearest
        // feasible proportional size between the request and original.
        let bad = solution.result.rect.width,
          good = group.width
        const at = width =>
          solve({ width: fixed(width), height: fixed((width * group.height) / group.width) })
        for (let i = 0; i < 16 && Math.abs(bad - good) > w.zoom / 64; i++) {
          const mid = (bad + good) / 2
          if (differs(at(mid))) bad = mid
          else good = mid
        }
        return at((round((good / w.zoom) * 64) * w.zoom) / 64)
      }
      const adjusted = { ...limits }
      for (const size of ['width', 'height']) {
        if (!mismatch(solution, size)) continue
        for (const [i, { rect, target }] of solution.plans.entries()) {
          if (Math.abs(rect[size] - target[size]) <= w.zoom / 64) continue
          const limit = (rect[size] * group[size]) / items[i].rect[size]
          if (rect[size] > target[size]) adjusted[size] = fixed(Math.max(adjusted[size].min, limit))
          else adjusted[size] = fixed(Math.min(adjusted[size].max, limit))
        }
      }
      return solve(adjusted)
    })
  }

  /* ── canvas/gestures ── */

  const gesturesKey = path => path.join('.')
  // What a running gesture needs from the mounted overlay.
  const overlays = new WeakMap()
  // A held arrow key is one undo step: its repeats carry the press's name.
  // The count outlives a mount, as the history does.
  let presses = 0

  // The one place that connects a gesture to the drag controller. The target
  // is the board document's root for a press inside a board, else the canvas.
  function run(w, target, e, x, y, g, click) {
    const overlay = overlays.get(w)
    let ops = [],
      started = false
    w.drag.begin(target, e, x, y, {
      start() {
        started = true
        g.start()
        overlay?.busy(true)
      },
      move(event, cx, cy) {
        ops = g.move(event, cx, cy)
        w.live.play(ops)
        overlay?.draw(g.marks?.() ?? [])
      },
      end() {
        w.live.undo()
        overlay?.busy(false)
        // A press that never became a drag keeps the handles and edges: a second press can land on them.
        if (started) overlay?.draw([])
        w.invalidate()
        g.end?.()
      },
      // The release has already undone the live list in this task: the
      // source redraws the same picture and nothing flashes.
      commit() {
        commit(w, ops, { records: g.records?.(), select: g.select?.() })
      },
      click,
    })
  }

  // A press on a board's name selects the board, and a drag moves the
  // selected boards. Hand, Space and a drawing tool leave it a click.
  // A disabled name still gets the press, so a locked board is asked here.
  function grab(w, b, e) {
    const name = e.currentTarget
    if (e.button !== 0 || editingBlocked(w) || locked(w, b.item.path)) return
    // The press takes the focus as a press on the canvas does, so the keys
    // act on the canvas afterwards. Move it first: an open text edit or
    // inspector field saves what was typed, before the selection changes
    // and the board moves.
    e.preventDefault()
    w.shell.querySelector('.canvas').focus({ preventScroll: true })
    if (!name.isConnected) return
    const path = b.item.path
    const included = w.session.selection().some(p => gesturesKey(p) === gesturesKey(path))
    if (!included) w.select(path, e.shiftKey)
    const still =
      w.tool !== 'Select' ||
      w.shell.querySelector('.canvas').classList.contains('hand') ||
      !board(w, path)
    const g = !still && boardMoving(w, w.session.selection(), e.clientX, e.clientY)
    run(w, name, e, e.clientX, e.clientY, g || { start() {}, move: () => [] }, () => {
      if (included) w.select(path, e.shiftKey)
    })
  }

  // A top-level layer that is no board, such as a text layer, is still a layer.
  const layers = w => w.session.selection().flatMap(p => board(w, p) ?? layer(w, p) ?? [])
  const gesturesPlace = (w, items, rects, merge) =>
    commit(
      w,
      items.flatMap((l, i) => l.propose(rects[i])),
      { merge },
    )

  // The align buttons. Several layers line up in the box around them, one
  // layer in its parent; with three or more there are gaps to make equal.
  function arrange(w) {
    const count = w.session.selection().length
    const usable = movable(w, layers(w)) && (count > 1 || w.session.selection()[0].length > 1)
    function align(vertical, index) {
      const pos = vertical ? 'y' : 'x',
        size = vertical ? 'height' : 'width'
      // Zoom can change without a redraw. Measure in the current viewport.
      const items = layers(w)
      if (!movable(w, items)) return
      const group = count > 1 ? bounds(items) : inside(w, items[0].parent)
      const sorted = items.sort((a, b) => a.rect[pos] - b.rect[pos])
      const gap = (group[size] - items.reduce((sum, l) => sum + l.rect[size], 0)) / (count - 1)
      let cursor = group[pos]
      gesturesPlace(
        w,
        sorted,
        sorted.map(({ rect }) => {
          const next = DOMRect.fromRect(rect)
          next[pos] = index === 3 ? cursor : group[pos] + ((group[size] - rect[size]) * index) / 2
          cursor += rect[size] + gap
          return next
        }),
      )
      w.shell.querySelector('.canvas').focus()
    }
    return row(
      ...[
        ['left', 'center', 'right', 'horizontally'],
        ['top', 'middle', 'bottom', 'vertically'],
      ].map((names, vertical) =>
        el(
          'div',
          { className: 'set' },
          ...names.slice(0, count > 2 ? 4 : 3).map((name, index) => {
            const b = button(
              (index === 3 ? 'Distribute ' : 'Align ') + name,
              () => align(!!vertical, index),
              index === 3 ? 'Distribute' : index === 1 ? 'AlignCentre' : 'AlignEdge',
              (index === 2 ? 2 : 0) + vertical,
            )
            b.disabled = !usable
            return b
          }),
        ),
      ),
    )
  }

  function gestures(w) {
    const { shell, session } = w
    const host = shell.querySelector('.canvas')
    const overlay = document.createElement('div')
    overlay.className = 'gestures'
    host.append(overlay)
    const selected = () => layers(w)
    let held = { key: '', name: '' }
    let tap = { edge: '', time: 0 }
    let origin = host.getBoundingClientRect()
    function mark(kind, x, y, width, height, parent = overlay, from = origin) {
      const node = document.createElement('div')
      node.className = kind
      node.dataset.testid = kind
      node.style.left = x - from.x + 'px'
      node.style.top = y - from.y + 'px'
      if (width !== undefined) node.style.width = width + 'px'
      if (height !== undefined) node.style.height = height + 'px'
      parent.append(node)
      return node
    }
    // A box of a layer's own size at its angle: what is placed in it turns with it.
    function turned(f, node = mark('box', 0, 0)) {
      node.style.left = f.x - origin.x + 'px'
      node.style.top = f.y - origin.y + 'px'
      node.style.width = f.width + 'px'
      node.style.height = f.height + 'px'
      node.style.rotate = f.angle ? f.angle + 'deg' : ''
      return node
    }
    function draw(marks) {
      overlay.replaceChildren()
      for (const m of marks) {
        const f = m.frame
        const node = f
          ? mark(m.kind, f.width / 2, f.height + 10, undefined, undefined, turned(f), {
              x: 0,
              y: 0,
            })
          : mark(m.kind, m.x, m.y, m.width, m.height)
        if (m.text !== undefined) node.textContent = m.text
      }
    }
    let busy = false
    overlays.set(w, {
      busy(on) {
        busy = on
        if (on) origin = host.getBoundingClientRect()
      },
      draw,
    })
    function paint() {
      if (busy) return
      const items = selected()
      if (!movable(w, items) && !flowing(w, session.selection())) {
        overlay.replaceChildren()
        return
      }
      origin = host.getBoundingClientRect()
      // One layer has its own box, at its angle. Several share their bounding box, which stands straight.
      const paths = session.selection()
      const f = paths.length === 1 ? frameOf(w, paths[0]) : undefined
      const r = f?.angle ? new DOMRect(f.x, f.y, f.width, f.height) : bounds(items)
      const box = turned(
        { x: r.x, y: r.y, width: r.width, height: r.height, angle: f?.angle ?? 0 },
        overlay.querySelector('.box') ?? undefined,
      )
      const place = (kind, x, y) => mark(kind, x, y, undefined, undefined, box, r)
      box.querySelector('.dimensions')?.remove()
      const corner = h => [
        h.includes('w') ? r.left : h.includes('e') ? r.right : r.x + r.width / 2,
        h.includes('n') ? r.top : h.includes('s') ? r.bottom : r.y + r.height / 2,
      ]
      // Just outside each corner the layers rotate. The zones lie under the
      // edges and the handles. A board does not turn.
      ;['nw', 'ne', 'se', 'sw'].forEach((h, i) => {
        const [x, y] = corner(h)
        const node = box.querySelector(`[data-rotate="${h}"]`) ?? place('turn', 0, 0)
        node.dataset.rotate = h
        node.hidden = paths.some(p => p.length < 2)
        node.style.rotate = i * 90 + 'deg'
        node.style.left = x - r.x + 'px'
        node.style.top = y - r.y + 'px'
      })
      // A strip along each edge, 4 px to either side of it and under the
      // handles, resizes like that edge's handle. A small box keeps its middle.
      const names = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw']
      // The cursor of the direction a handle faces on screen. Several layers
      // do not resize while one stands at an angle: their handles show none.
      const stuck = paths.length > 1 && paths.some(p => askew(w.element(p)))
      const cursor = h =>
        stuck
          ? ''
          : names[(names.indexOf(h) + Math.round((f?.angle ?? 0) / 45) + 8) % 8] + '-resize'
      for (const h of ['n', 'e', 's', 'w']) {
        const flat = h === 'n' || h === 's',
          inner = Math.min(4, (flat ? r.height : r.width) / 4)
        const node = box.querySelector(`[data-edge="${h}"]`) ?? place('edge', 0, 0)
        node.dataset.edge = h
        node.style.cursor = cursor(h)
        node.style.left =
          (h === 'e' ? r.right - inner : h === 'w' ? r.left - 4 : r.left) - r.x + 'px'
        node.style.top = (h === 's' ? r.bottom - inner : h === 'n' ? r.top - 4 : r.top) - r.y + 'px'
        node.style.width = (flat ? r.width : 4 + inner) + 'px'
        node.style.height = (flat ? 4 + inner : r.height) + 'px'
      }
      for (const h of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
        const [x, y] = corner(h)
        const grip = box.querySelector(`[data-handle="${h}"]`) ?? place('grip', 0, 0)
        if (!grip.dataset.handle) {
          grip.dataset.handle = h
          grip.append(document.createElement('span'))
        }
        grip.style.cursor = cursor(h)
        grip.style.left = x - r.x + 'px'
        grip.style.top = y - r.y + 'px'
        // Into the box it reaches 8 px, or a quarter of a small one.
        const cut = (side, size) => (h.includes(side) ? Math.max(0, 8 - size / 4) : 0) + 'px '
        grip.style.setProperty(
          '--cut',
          cut('s', r.height) + cut('w', r.width) + cut('n', r.height) + cut('e', r.width),
        )
      }
      const size = dimensions(r, w.zoom)
      place(size.kind, size.x, size.y).textContent = size.text
    }
    const stop = w.register(6, ({ event: e, path, hit: raw, x, y }) => {
      if (editingBlocked(w)) return false
      if ('key' in e) {
        const arrow = /^Arrow(Left|Right|Up|Down)$/.test(e.key)
        if (e.type === 'keyup' && e.key === held.key) held = { key: '', name: '' }
        if (e.type !== 'keydown' || e.isComposing) return false
        if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || !arrow) return false
        const items = selected()
        if (!movable(w, items)) return false
        e.preventDefault()
        const delta = (e.shiftKey ? 10 : 1) * w.zoom
        // A repeat joins only the press of its own key. Releasing another arrow leaves it held.
        if (!e.repeat) held = { key: e.key, name: 'nudge' + ++presses }
        gesturesPlace(
          w,
          items,
          items.map(({ rect }) => {
            const next = DOMRect.fromRect(rect)
            next[e.key === 'ArrowLeft' || e.key === 'ArrowRight' ? 'x' : 'y'] += /Left|Up/.test(
              e.key,
            )
              ? -delta
              : delta
            return next
          }),
          e.key === held.key ? held.name : undefined,
        )
        return true
      }
      if (
        e.type !== 'pointerdown' ||
        e.button !== 0 ||
        w.tool !== 'Select' ||
        host.classList.contains('hand')
      )
        return false
      const hit = e.target
      const edge = hit.closest('[data-edge]')?.dataset.edge
      // The zone around a corner is a handle that rotates.
      const handle =
        hit.closest('[data-handle]')?.dataset.handle ??
        edge ??
        (hit.closest('[data-rotate]') ? 'rotate' : '')
      const old = session.selection()
      // A press on empty canvas is a marquee over boards, one on a board's
      // background a marquee over that board's children.
      // A selected board moves by its background too.
      const mover =
        !handle &&
        !e.shiftKey &&
        raw?.length === 1 &&
        old.some(p => gesturesKey(p) === gesturesKey(raw)) &&
        board(w, raw)
          ? boardMoving(w, old, x, y)
          : undefined
      const marquee = !handle && !mover && (!raw || raw.length === 1)
      if (!handle && !marquee && path) {
        if (locked(w, path)) return false
        const included = old.some(p => gesturesKey(p) === gesturesKey(path))
        if (included && e.shiftKey) return false
        if (!included) w.select(path, e.shiftKey)
      }
      const paths = session.selection()
      const target =
        hit.ownerDocument === document ? (handle ? host : hit) : hit.ownerDocument.documentElement
      function click() {
        // Two presses on one edge within half a second are a double press.
        if (edge) {
          const twice = tap.edge === edge && e.timeStamp - tap.time < 500
          tap = { edge: twice ? '' : edge, time: e.timeStamp }
          if (twice) hug(w, paths, edge)
        }
        if (handle) return
        if (!path) {
          if (!e.shiftKey) session.select([])
        } else if (marquee || (!e.shiftKey && old.some(p => gesturesKey(p) === gesturesKey(path))))
          w.select(path, e.shiftKey)
      }
      e.preventDefault()
      host.focus({ preventScroll: true })
      const g = marquee
        ? undefined
        : (mover ??
          (handle === 'rotate'
            ? rotating(w, paths, x, y)
            : handle
              ? (boardResizing(w, paths, handle, x, y) ?? resizing(w, paths, handle, x, y))
              : moving(w, paths, x, y)))
      if (g) {
        run(w, target, e, x, y, g, click)
        return true
      }
      if (!marquee) {
        // A handle that has nothing to do leaves the selection alone.
        if (path && !handle && !e.shiftKey && selected().length > 1) w.select(path)
        return true
      }
      // Everything a click does not need is measured once the drag starts.
      let candidates = []
      let done
      function start() {
        // A board is as large as its frame, whatever its content measures.
        const items = raw
          ? (lookup(w, raw)?.children ?? []).filter(i => 'tagName' in i.node)
          : w.boards.map(b => b.item)
        candidates = items.flatMap((i, n) => {
          const path = i.instancePath ?? i.path
          const rect = locked(w, path)
            ? undefined
            : raw
              ? w.box(path)
              : w.boards[n].frame.getBoundingClientRect()
          return rect ? [{ rect, path }] : []
        })
        origin = host.getBoundingClientRect()
        busy = true
      }
      function end() {
        busy = false
        overlay.replaceChildren()
        w.invalidate()
      }
      // The marquee draws on the overlay only.
      w.drag.begin(target, e, x, y, { start, move, end, click, commit: () => done?.() })
      function move(_, cx, cy) {
        const r = new DOMRect(Math.min(x, cx), Math.min(y, cy), Math.abs(cx - x), Math.abs(cy - y))
        overlay.replaceChildren()
        mark('marquee', r.x, r.y, r.width, r.height)
        const paths = e.shiftKey ? [...old] : []
        for (const { rect, path } of candidates) {
          if (
            rect.left >= r.right ||
            rect.right <= r.left ||
            rect.top >= r.bottom ||
            rect.bottom <= r.top
          )
            continue
          if (!paths.some(p => gesturesKey(p) === gesturesKey(path))) paths.push(path)
        }
        done = () => session.select(paths)
      }
      return true
    })
    shell.addEventListener('geometry', paint)
    return () => {
      stop()
      shell.removeEventListener('geometry', paint)
      overlays.delete(w)
      overlay.remove()
    }
  }

  /* ── workspace/tools ── */

  // Header shortcuts can reach the workspace even when the studio is inert.
  function editingBlocked(w) {
    return !!w.regions.svg.closest('.studio:is([hidden],[inert])')
  }

  function lookup(w, path) {
    let children = w.view.roots,
      item
    for (const index of path) {
      item = children[index]
      if (!item) return
      children = item.children
    }
    return item
  }

  function locked(w, path) {
    return path.some((_, i) => {
      const item = lookup(w, path.slice(0, i + 1))
      return !item || attr(item, 'inert') !== undefined
    })
  }

  function measureFlex(w, children, css, dragged) {
    const vertical = css.flexDirection.startsWith('column')
    const reverse = css.flexDirection.endsWith('reverse') !== (!vertical && css.direction === 'rtl')
    const sign = reverse ? -1 : 1
    let offset = 0
    const lines = []
    let previousEnd = -Infinity
    for (const [index, child] of children.entries()) {
      const el = w.element(child.path),
        r = w.box(child.path)
      if (!el || !r) continue
      const style = el.ownerDocument.defaultView.getComputedStyle(el)
      if (style.display === 'none' || style.position === 'absolute' || style.position === 'fixed')
        continue
      const mid = sign * (vertical ? r.y + r.height / 2 : r.x + r.width / 2)
      const low = vertical ? r.left : r.top,
        high = vertical ? r.right : r.bottom
      let line = lines.at(-1)
      // Alignment can separate siblings across the cross axis within one line.
      // Compare margin boxes for line restarts, keeping border-box midpoints
      // for hit testing. Computed margins include distributed auto space.
      const half = (vertical ? r.height : r.width) / 2
      const before = parseFloat(vertical ? style.marginTop : style.marginLeft) * w.zoom
      const after = parseFloat(vertical ? style.marginBottom : style.marginRight) * w.zoom
      const restart = mid - half - (reverse ? after : before) < previousEnd - 0.01 * w.zoom
      previousEnd = mid + half + (reverse ? before : after)
      if (
        !line ||
        (css.flexWrap !== 'nowrap' && restart && (low >= line.high || high <= line.low))
      ) {
        line = { offset, low, high, items: [] }
        lines.push(line)
      }
      line.low = Math.min(line.low, low)
      line.high = Math.max(line.high, high)
      // Keep the dragged items' geometry for line breaks and cross-axis hits.
      if (!dragged?.includes(child)) line.items.push({ index: dragged ? offset++ : index, mid })
    }
    return (x, y) => {
      if (!lines.length) return children.length
      const main = sign * (vertical ? y : x),
        cross = vertical ? x : y
      const distance = line => Math.max(0, line.low - cross, cross - line.high)
      const line = lines.reduce((a, b) => (distance(b) < distance(a) ? b : a))
      const { items } = line
      if (!items.length) return line.offset
      return items.find(item => main < item.mid)?.index ?? items.at(-1).index + 1
    }
  }

  // The size a drawn edge gets in the source, also shown while drawing.
  const toolsSpan = (w, delta) => Math.max(1, Math.round(Math.abs(delta) / w.zoom))
  // A square takes the larger side and keeps the direction of the drag.
  const toolsSides = (dx, dy, square) => {
    const n = Math.max(Math.abs(dx), Math.abs(dy))
    return square ? [dx < 0 ? -n : n, dy < 0 ? -n : n] : [dx, dy]
  }

  // May a layer be dropped into this one. A board takes layers even when it
  // holds none; a layer inside one must look like a frame, not a rectangle.
  function accepts(w, path) {
    const item = lookup(w, path),
      el = w.element(path)
    if (
      !item ||
      !el ||
      !('tagName' in item.node) ||
      item.node.tagName !== 'div' ||
      item.instancePath ||
      locked(w, path)
    )
      return false
    const css = el.ownerDocument.defaultView.getComputedStyle(el)
    return (
      path.length === 1 ||
      item.children.some(i => 'tagName' in i.node) ||
      css.display.endsWith('flex') ||
      css.overflow !== 'visible'
    )
  }

  // The titles or ids in use.
  const toolsNames = (w, key) => new Set([...walk(w.view.roots)].map(i => attr(i, key)))

  // The instructions that draw a new layer from a press at x,y dragged by dx,dy.
  function shape(w, parent, tool, x, y, dx, dy, click, square) {
    // A list played while drawing holds the layer itself: measure without it.
    w.live.undo()
    const el = w.element(parent.path)
    if (!el || !('tagName' in parent.node)) return []
    if (square) [dx, dy] = toolsSides(dx, dy, true)
    const css = el.ownerDocument.defaultView.getComputedStyle(el)
    const flex = css.display.endsWith('flex')
    const index = flex ? measureFlex(w, parent.children, css)(x, y) : parent.children.length
    const sibling = parent.children[index]
    // The middle of the dragged area is the middle of the layer, whatever the angle of the parent.
    const hx = click ? 0 : dx / 2,
      hy = click ? 0 : dy / 2,
      mid = w.screenToLocal(parent.path, x + hx, y + hy)
    const local = { x: mid.x - Math.abs(hx) / w.zoom, y: mid.y - Math.abs(hy) / w.zoom }
    const text = tool === 'Text',
      frame = tool === 'Frame'
    const tag = text ? 'span' : 'div'
    const size = (delta, fallback) => (click ? fallback : toolsSpan(w, delta))
    const position = flex
      ? 'position:relative;'
      : 'position:absolute;left:' + Math.round(local.x) + 'px;top:' + Math.round(local.y) + 'px;'
    const style =
      position +
      'width:' +
      size(dx, frame ? 240 : 100) +
      'px;height:' +
      size(dy, frame ? 160 : text ? 24 : 80) +
      'px;' +
      (text
        ? 'display:block;white-space:pre-wrap'
        : frame
          ? 'overflow:hidden;background-color:white'
          : 'background-color:#cbd5e1')
    const name = unused(toolsNames(w, 'title'), tool)
    const html =
      '<' +
      tag +
      ' title="' +
      name +
      '" style="' +
      style +
      '">' +
      (text ? 'Text' : '') +
      '</' +
      tag +
      '>'
    // The place is in front of the sibling. Text or a comment there has no
    // path of its own: the layer in front of it names the same place.
    const place = !sibling
      ? {}
      : 'tagName' in sibling.node
        ? { before: sibling.path }
        : { after: parent.children[index - 1].path }
    const ops = [{ kind: 'insert', parent: parent.path, ...place, html }]
    if (!flex && css.position === 'static')
      ops.push({ kind: 'style', path: parent.path, property: 'position', value: 'relative' })
    return ops
  }

  // A new board from a press at x,y on the empty canvas dragged by dx,dy.
  // Add artboard's board, clipped as a Frame is, at the place it was drawn.
  function sheet(w, x, y, dx, dy, click) {
    const origin = w.shell.querySelector('.surface').getBoundingClientRect()
    const names = w.view.roots.map(label).filter(Boolean)
    let n = names.length + 1
    while (names.includes('Board ' + n)) n++
    const at = (start, delta, zero) =>
      digits(Math.round((start + Math.min(0, click ? 0 : delta) - zero) / w.zoom) || 0)
    return [
      {
        kind: 'insert',
        parent: [],
        html:
          '<div title="Board ' +
          n +
          '" style="position:relative;width:' +
          (click ? 640 : toolsSpan(w, dx)) +
          'px;height:' +
          (click ? 480 : toolsSpan(w, dy)) +
          'px;background-color:white;overflow:hidden" x="' +
          at(x, dx, origin.x) +
          '" y="' +
          at(y, dy, origin.y) +
          '"></div>',
      },
    ]
  }

  function drawing(w) {
    const host = w.shell.querySelector('.canvas')
    const bar = w.regions.tools
    const select = bar.querySelector('[data-action=Select]')
    const add = bar.querySelector('[data-action=add]')
    const buttons = new Map()
    function container(path) {
      if (locked(w, path)) return
      let parent = lookup(w, path)
      while (
        parent &&
        (parent.instancePath || !('tagName' in parent.node) || parent.node.tagName !== 'div')
      )
        parent = lookup(w, parent.path.slice(0, -1))
      return parent
    }
    function cancel() {
      buttons.forEach(b => b.setAttribute('aria-pressed', 'false'))
    }
    function choose(name) {
      if (editingBlocked(w)) return
      select.click()
      w.tool = name
      select.setAttribute('aria-pressed', 'false')
      buttons.get(name).setAttribute('aria-pressed', 'true')
    }
    function reset(e) {
      // A Fit press only moves the view: the drawing tool stays.
      const b = e.target.closest('[data-action=Select],[data-action=Hand],[data-action=add]')
      if (b) cancel()
      if (b === add && buttons.has(w.tool)) select.click()
    }
    bar.addEventListener('click', reset)
    for (const name of ['Frame', 'Rectangle', 'Text']) {
      const b = document.createElement('button')
      b.append(icon(name === 'Rectangle' ? 'Box' : name), name)
      b.title = name + ' (' + name[0] + ')'
      b.onclick = () => choose(name)
      buttons.set(name, b)
      add.before(b)
    }
    const stop = w.register(5, ({ event: e, hit: path, x, y }) => {
      if (editingBlocked(w)) return false
      if ('key' in e) {
        if (e.type !== 'keydown' || e.isComposing || e.metaKey || e.ctrlKey || e.altKey)
          return false
        const key = e.key.toLowerCase()
        const tool = [...buttons.keys()].find(t => t[0].toLowerCase() === key)
        if (tool) choose(tool)
        else if (
          key === 'enter' &&
          buttons.has(w.tool) &&
          !(e.target instanceof HTMLButtonElement)
        ) {
          const selected = w.session.selection().at(-1)
          const parent = selected && container(selected)
          const box = parent && w.box(parent.path)
          const el = parent && w.element(parent.path)
          if (!e.repeat && parent && box && el) {
            const name = w.tool
            select.click()
            commit(
              w,
              shape(
                w,
                parent,
                name,
                box.x + (40 + el.clientLeft) * w.zoom,
                box.y + (48 + el.clientTop) * w.zoom,
                0,
                0,
                true,
                false,
              ),
              { select: [] },
            )
          }
        } else if (key === 'b') add.click()
        else if (key === 'escape' && buttons.has(w.tool)) select.click()
        else return false
        e.preventDefault()
        return true
      }
      if (!buttons.has(w.tool) || host.classList.contains('hand')) return false
      // A Frame pressed outside every board is a new board. Leave other
      // presses to the viewport: outside the boards it pans.
      const out =
        e.type === 'pointerdown' &&
        e.button === 0 &&
        w.tool === 'Frame' &&
        !w.boardAt(x, y)
      if (e.type === 'pointerdown' && (e.button !== 0 || !path) && !out) return false
      e.preventDefault()
      if (out) {
        let dx = 0,
          dy = 0
        run(
          w,
          e.target,
          e,
          x,
          y,
          {
            start() {},
            move(event, cx, cy) {
              ;[dx, dy] = toolsSides(cx - x, cy - y, event.shiftKey)
              return sheet(w, x, y, dx, dy, false)
            },
            marks: () => [
              {
                kind: 'board',
                x: Math.min(x, x + dx),
                y: Math.min(y, y + dy),
                width: toolsSpan(w, dx) * w.zoom,
                height: toolsSpan(w, dy) * w.zoom,
              },
              {
                kind: 'dimensions',
                x: x + dx / 2,
                y: Math.max(y, y + dy) + 10,
                text: toolsSpan(w, dx) + ' × ' + toolsSpan(w, dy),
              },
            ],
            select: () => [],
            end() {
              select.click()
            },
          },
          () => commit(w, sheet(w, x, y, 0, 0, true), { select: [] }),
        )
        return true
      }
      const parent = e.type === 'pointerdown' && path && container(path)
      if (parent) {
        const tool = w.tool,
          hit = e.target
        let dx = 0,
          dy = 0,
          square = false
        // The parent may be replaced while the pointer is down.
        const ops = click =>
          lookup(w, parent.path) === parent
            ? shape(w, parent, tool, x, y, dx, dy, click, square)
            : []
        run(
          w,
          hit.ownerDocument === document ? hit : hit.ownerDocument.documentElement,
          e,
          x,
          y,
          {
            start() {},
            move(event, cx, cy) {
              dx = cx - x
              dy = cy - y
              square = event.shiftKey
              return ops(false)
            },
            marks() {
              const [a, b] = toolsSides(dx, dy, square)
              return [
                {
                  kind: 'dimensions',
                  x: x + a / 2,
                  y: Math.max(y, y + b) + 10,
                  text: toolsSpan(w, a) + ' × ' + toolsSpan(w, b),
                },
              ]
            },
            select: () => [],
            end() {
              select.click()
            },
          },
          () => commit(w, ops(true), { select: [] }),
        )
      }
      return true
    })
    return () => {
      stop()
      cancel()
      bar.removeEventListener('click', reset)
      buttons.forEach(b => b.remove())
    }
  }

  /* ── source/guides ── */

  // Help lines of the editor over a frame, docs/figma-ui/guides.md. The frame
  // keeps them in one record, the canvas in one at the top of the file.
  const guideNote = 'artboard-guides/1'
  // Stretch has no size of its own, and so no count that follows from one.
  const span = `(?:\\d+ stretch auto|(?:\\d+|auto) (?:min|max|center) ${number})`
  const entry = `(?:(?:grid ${number}|(?:columns|rows) ${span} -?${number} ${number}) #(?:[\\da-fA-F]{2}){3,4}(?: hidden)?|[xy] -?\\d+)`
  notes.set(guideNote, RegExp(`^${entry}(?:;${entry})*$`))

  // `children` of an element, or the roots of the file for the canvas.
  function readGuides(children) {
    const guides = { layout: [], ruler: [] }
    const [note, more] = noted(children, guideNote)
    if (note && !more)
      for (const text of note.value.split(';')) {
        const [name, ...parts] = text.split(' ')
        if (name === 'x' || name === 'y') {
          guides.ruler.push({ axis: name, at: +parts[0] })
          continue
        }
        // A grid has the rest of what new columns have, and Stretch the size it
        // gets when it is left.
        const [count, align, size, offset, gutter] =
          name === 'grid' ? ['5', 'stretch', parts.shift(), '0', '20'] : parts.splice(0, 5)
        guides.layout.push({
          pattern: name,
          color: parts[0],
          ...(parts[1] && { hidden: true }),
          size: size === 'auto' ? 10 : +size,
          count: count === 'auto' ? count : +count,
          align: align,
          offset: +offset,
          gutter: +gutter,
        })
      }
    return guides
  }

  function guideOp(path, { layout, ruler }) {
    const entries = [
      ...layout.map(g =>
        [
          g.pattern,
          ...(g.pattern === 'grid'
            ? [g.size]
            : [g.count, g.align, g.align === 'stretch' ? 'auto' : g.size, g.offset, g.gutter]),
          g.color,
          ...(g.hidden ? ['hidden'] : []),
        ].join(' '),
      ),
      ...ruler.map(g => g.axis + ' ' + g.at),
    ]
    return { kind: 'note', path, name: guideNote, value: entries.join(';') || null }
  }

  // The bars of a guide along x, for rows along y, cut at the frame. A grid
  // gives its lines along the width.
  function bars({ pattern, size, count, align, offset, gutter }, width, height) {
    const length = pattern === 'rows' ? height : width
    let step = size + gutter
    if (pattern === 'grid') [step, size, count, align, offset] = [size, 1, 'auto', 'min', 0]
    else if (align === 'stretch' && count !== 'auto') {
      step = (length - 2 * offset + gutter) / count
      size = step - gutter
    }
    if (count === 'auto') count = Math.ceil((length - (align === 'center' ? 0 : offset)) / step)
    // Under a pixel there is nothing to see, and past 2 ** 53 no next bar to count to.
    if (!(size > 0 && step >= 1 && count < 1e15)) return []
    const rest = length - count * step + (pattern === 'grid' ? 0 : gutter)
    const first = align === 'max' ? rest - offset : align === 'center' ? rest / 2 : offset
    const seen = []
    for (
      let i = Math.max(0, Math.floor((-size - first) / step) + 1);
      i < count && first + i * step < length;
      i++
    ) {
      const start = Math.max(0, first + i * step)
      seen.push([start, Math.min(length, first + i * step + size) - start])
    }
    return seen
  }

  /* ── canvas/guides ── */

  // The ruler guide that is selected, or the one under the pointer during a
  // `drag`, which is the place it was taken from.
  // Where a new guide is taken from: no frame has this path.
  const nowhere = { path: [-1], index: 0 }
  const canvas = []
  const read = (w, path) =>
    readGuides(path.length ? (lookup(w, path)?.children ?? []) : w.view.roots)
  // Those of them the editor shows.
  function shown(w, path) {
    const { layout, ruler } = read(w, path)
    return { layout: w.guides ? layout.filter(g => !g.hidden) : [], ruler: w.rulers ? ruler : [] }
  }
  // The box the guides of a frame are measured in. The canvas has only a zero.
  function place(w, path) {
    if (path.length) return frameOf(w, path)
    const { x, y } = w.shell.querySelector('.surface').getBoundingClientRect()
    return { x, y, cx: x, cy: y, width: 0, height: 0, angle: 0 }
  }

  // Writes a ruler guide in the place of another, in one step. Without `next`
  // the old one goes. The one written is selected.
  function put(w, held, old, next) {
    const moved = next && next.path.join() !== old.path.join()
    const from = read(w, old.path),
      to = moved ? read(w, next.path) : from
    from.ruler.splice(old.index, 1)
    if (next) to.ruler.splice(moved ? Infinity : old.index, 0, next)
    // The canvas's record can stand in front of the board, whose path changes as it goes.
    const board = next && w.board(next.path)
    if (
      commit(
        w,
        [
          ...(old === nowhere ? [] : [guideOp(old.path, from)]),
          ...(moved ? [guideOp(next.path, to)] : []),
        ],
        { select: [] },
      ) &&
      next
    )
      held.now = {
        ...next,
        path: board ? [...board.item.path, ...next.path.slice(1)] : canvas,
        index: to.ruler.indexOf(next),
      }
  }

  // Drags a ruler guide: a new one along `axis`, or the one at `old`.
  function pull(w, held, e, axis, old = nowhere) {
    if (e.button || w.drag.active) return
    const host = w.shell.querySelector('.canvas')
    e.stopPropagation()
    e.preventDefault()
    // An open text edit or field writes what was typed before anything is read.
    host.focus({ preventScroll: true })
    if (old !== nowhere) {
      w.session.select([])
      held.now = { ...read(w, old.path).ruler[old.index], ...old }
    }
    const was = held.now
    let next
    w.drag.begin(host, e, e.clientX, e.clientY, {
      move(_, x, y) {
        held.drag = old
        const own = old.path.length > 1 && w.box(old.path),
          board = w.boardAt(x, y)?.item.path
        // Inside a board a guide stays with its frame while it is over it.
        const path =
          own && x >= own.x && x < own.right && y >= own.y && y < own.bottom
            ? old.path
            : board && accepts(w, board)
              ? board
              : canvas
        const r = place(w, path),
          at = Math.round(
            (turn(-r.angle, x - r.cx, y - r.cy)[axis] + (axis === 'x' ? r.width : r.height) / 2) /
              w.zoom,
          )
        // Over its ruler it is thrown away.
        held.now = next =
          (axis === 'x' ? x : y) - host.getBoundingClientRect()[axis] < 20
            ? undefined
            : { axis, at, path }
      },
      end() {
        held.now = was
        held.drag = undefined
        w.invalidate()
      },
      commit() {
        put(w, held, old, next)
      },
    })
  }

  // The bars of a guide along x and those along y.
  const sides = (g, width, height) =>
    g.pattern === 'rows'
      ? [[], bars(g, width, height)]
      : [bars(g, width, height), g.pattern === 'grid' ? bars(g, height, width) : []]

  // What a layer in the frame snaps to: a place on one axis and NaN, which is
  // near nothing, on the other. The ruler guides of all that is around it count
  // too. A turned frame has no lines along the axes.
  function snapLines(w, frame) {
    return [frame, ...frame.map((_, i) => frame.slice(0, i))].flatMap(path => {
      const { layout, ruler } = shown(w, path)
      const f = layout.length + ruler.length ? place(w, path) : undefined
      if (!f || f.angle) return []
      const z = w.zoom
      const line = (at, down) =>
        down ? new DOMRect(NaN, f.y + at * z, NaN, 0) : new DOMRect(f.x + at * z, NaN, 0, NaN)
      return [
        ...(path === frame
          ? layout.flatMap(g =>
              sides(g, round(f.width / z), round(f.height / z)).flatMap((list, down) =>
                list.flatMap(([at, size]) =>
                  g.pattern === 'grid'
                    ? line(at, !!down)
                    : [line(at, !!down), line(at + size, !!down)],
                ),
              ),
            )
          : []),
        ...ruler.map(g => line(g.at, g.axis === 'y')),
      ]
    })
  }

  // The two ends of a ruler guide: it is as long as its frame, or goes `past` it, and endless on the canvas.
  function points({ axis, at }, path, width, height, past = 0) {
    if (!path.length) past = 1e6
    const ends = [at, -past, at, (axis === 'x' ? height : width) + past]
    return axis === 'x' ? ends : ends.reverse()
  }
  // One path per guide and direction, however many bars it has, in the
  // frame's own pixels. As in Figma the lines of a grid add up where they cross.
  // A ruler guide the pointer can take has a wider line over it, one that is
  // dragged goes on in dots beside its frame.
  const shapes = ({ path, guides: { layout, ruler }, free, kind = '' }, width, height, dots) =>
    [
      ...layout.flatMap(g =>
        sides(g, width, height).map((list, down) =>
          list.length
            ? `<path fill="${g.color}" d="${list
                .map(([at, size]) =>
                  down ? `M0 ${at}h${width}v${size}H0z` : `M${at} 0h${size}v${height}h${-size}z`,
                )
                .join('')}"/>`
            : '',
        ),
      ),
      ...ruler.map((g, i) => {
        const at = points(g, path, width, height)
        return (
          (kind === 'taken' && path.length
            ? `<path class="line dots" d="M${points(g, path, width, height, dots)}"/>`
            : '') +
          `<path class="line ${kind}" d="M${at}"/>` +
          (free
            ? `<polyline data-i="${i}" points="${at}" cursor="${g.axis === 'x' ? 'ew' : 'ns'}-resize"/>`
            : '')
        )
      }),
    ].join('')

  // Draws the guides of every frame and of the canvas under the outlines and
  // the handles, which so take a press before a guide does.
  function guides(w, held) {
    const {
      shell,
      session,
      regions: { svg },
    } = w
    svg.insertAdjacentHTML('afterbegin', '<g class="guides"/>')
    const layer = svg.firstElementChild
    let state = [],
      frames = []
    shell.addEventListener('geometry', () => {
      // Hidden guides hold no selection.
      if (!w.rulers && held.now) session.select([])
      const { now, drag } = held,
        next = [w.view, w.live.note, w.guides, w.rulers, drag, !now]
      if (next.some((value, i) => value !== state[i])) {
        state = next
        frames = [canvas, ...[...walk(w.boards.map(b => b.item))].map(i => i.path)].flatMap(
          path => {
            const guides = shown(w, path)
            // The one that is dragged is drawn where it goes.
            if (drag?.path.join() === path.join()) guides.ruler.splice(drag.index, 1)
            return guides.ruler.length + guides.layout.length
              ? [{ path, guides, free: !path.length || accepts(w, path) }]
              : []
          },
        )
        layer.innerHTML = '<g/>'.repeat(frames.length + 1)
      }
      const all = now
        ? [
            ...frames,
            { path: now.path, guides: { layout: [], ruler: [now] }, kind: drag ? 'taken' : 'on' },
          ]
        : frames
      if (!all.length) return
      const origin = svg.getBoundingClientRect()
      for (const [i, f] of all.entries()) {
        const r = place(w, f.path),
          node = layer.children[i]
        // A frame that is not on screen has no box.
        const at = r
          ? `rotate(${r.angle} ${r.cx - origin.x} ${r.cy - origin.y})translate(${r.x - origin.x} ${r.y - origin.y})scale(${w.zoom})`
          : 'scale(0)'
        if (at !== f.at) node.setAttribute('transform', (f.at = at))
        if (!r) continue
        const width = round(r.width / w.zoom),
          height = round(r.height / w.zoom),
          size = width + ' ' + height
        if (size !== f.size) {
          f.size = size
          node.innerHTML = shapes(f, width, height, 9e3 / w.zoom)
          node.onpointerdown = e => {
            const index = +e.target.dataset.i
            pull(w, held, e, f.guides.ruler[index].axis, { path: f.path, index })
          }
        }
      }
    })
    // Before a drawing tool, the clipboard and Done, which have these keys too.
    w.register(4, ({ event: e }) => {
      if (
        !held.now ||
        !('key' in e) ||
        e.type !== 'keydown' ||
        editingBlocked(w) ||
        !/^(Escape|Delete|Backspace)$/.test(e.key)
      )
        return false
      e.preventDefault()
      if (e.key === 'Escape') session.select([])
      else put(w, held, held.now)
      return true
    })
    // What else is selected, or changes the file, takes the selection over.
    return session.onSelection(() => {
      held.now = undefined
    })
  }

  /* ── canvas/move ── */

  // `select` names the selection a release carries over, when it is not the
  // current one; `end` runs once for every outcome, after the live list is undone.
  // Viewport pixels. A size label with a `frame` hangs under that turned box.

  const moveKey = path => path.join('.')
  const round = n => Math.round(n * 1000) / 1000
  function layer(w, path, resizing = false) {
    const item = lookup(w, path),
      el = w.element(path),
      rect = w.box(path)
    if (!item || !el || !rect || locked(w, path) || item.instancePath) return
    const css = el.ownerDocument.defaultView.getComputedStyle(el)
    const parent = path.slice(0, -1)
    const offset = (value, fallback) => (value === 'auto' ? fallback : parseFloat(value))
    const content = css.boxSizing === 'content-box'
    const insetX =
      parseFloat(css.paddingLeft) +
      parseFloat(css.paddingRight) +
      parseFloat(css.borderLeftWidth) +
      parseFloat(css.borderRightWidth)
    const insetY =
      parseFloat(css.paddingTop) +
      parseFloat(css.paddingBottom) +
      parseFloat(css.borderTopWidth) +
      parseFloat(css.borderBottomWidth)
    // A side drag can reflow the untouched auto axis even with pixel limits.
    // Computed width/height already contain used pixels, so inspect declarations.
    const authoredWidth = el.style.width,
      authoredHeight = el.style.height
    const automatic = value => !value || value === 'auto' || value.endsWith('-content')
    const dependent =
      resizing &&
      (automatic(authoredWidth) ||
        automatic(authoredHeight) ||
        [css.minWidth, css.maxWidth, css.minHeight, css.maxHeight].some(v =>
          v.endsWith('-content'),
        ))
    // Absolute percentage limits use the containing block's padding box.
    function limits(min, max, inset, horizontal) {
      function resolve(value, fallback) {
        if (value.endsWith('px')) return parseFloat(value)
        if (!value.endsWith('%')) return fallback
        const block = el.offsetParent ?? el.ownerDocument.documentElement
        return (parseFloat(value) * (horizontal ? block.clientWidth : block.clientHeight)) / 100
      }
      const extra = content ? inset : 0
      const low = Math.max(inset, extra + 1, extra + resolve(min, 0))
      const high = Math.max(low, extra + resolve(max, Infinity))
      return [low * w.zoom, high * w.zoom]
    }
    const [minWidth, maxWidth] = limits(css.minWidth, css.maxWidth, insetX, true)
    const [minHeight, maxHeight] = limits(css.minHeight, css.maxHeight, insetY, false)
    // Computed offsets can be pixels even for auto. Keep the authored anchor
    // and measure its change at the corresponding border-box edge.
    const fixed = value => !!value && value !== 'auto'
    const stretchX = fixed(el.style.right) && fixed(el.style.left) && !fixed(el.style.width)
    const stretchY = fixed(el.style.bottom) && fixed(el.style.top) && !fixed(el.style.height)
    const right = fixed(el.style.right) && (!fixed(el.style.left) || stretchX)
    const bottom = fixed(el.style.bottom) && (!fixed(el.style.top) || stretchY)
    const z = w.zoom
    const block = el.offsetParent ?? el.ownerDocument.documentElement
    const left = offset(css.left, el.offsetLeft),
      top = offset(css.top, el.offsetTop)
    const availableX = stretchX
      ? block.clientWidth - parseFloat(css.marginLeft) - parseFloat(css.marginRight)
      : 0
    const availableY = stretchY
      ? block.clientHeight - parseFloat(css.marginTop) - parseFloat(css.marginBottom)
      : 0
    // The computed style is live and a played list writes to the element, so
    // every value propose needs is read here, before the first play.
    const farX = parseFloat(css.right),
      farY = parseFloat(css.bottom)
    // The offsets run along the parent's axes, which its angle turns on screen.
    // Read here too: a played list can hold the layer in another parent.
    const spin = angle(el.parentElement)
    // Returns the declarations that put the border box at a viewport rectangle.
    function propose(target) {
      const writes = {}
      let near = { x: target.x - rect.x, y: target.y - rect.y },
        far = { x: rect.right - target.right, y: rect.bottom - target.bottom }
      if (spin) {
        // In a turned parent a layer only moves here: its far edges go the other way.
        near = turn(-spin, near.x, near.y)
        far = { x: -near.x, y: -near.y }
      }
      const dx = round(near.x / z),
        dy = round(near.y / z)
      const resizeX = round((target.width - rect.width) / z) !== 0
      const resizeY = round((target.height - rect.height) / z) !== 0
      function put(name, n) {
        writes[name] = round(n) + 'px'
      }
      if (dx && (!right || stretchX)) put('left', left + dx)
      if (dy && (!bottom || stretchY)) put('top', top + dy)
      // A clamped auto size can leave unused space between opposing offsets.
      // Reconstruct the far inset on resize, but translate both on a move.
      if (stretchX && resizeX) put('right', availableX - left - dx - target.width / z)
      else if (right && round(far.x)) put('right', farX + far.x / z)
      if (stretchY && resizeY) put('bottom', availableY - top - dy - target.height / z)
      else if (bottom && round(far.y)) put('bottom', farY + far.y / z)
      if (resizeX && !stretchX) put('width', target.width / z - (content ? insetX : 0))
      if (resizeY && !stretchY) put('height', target.height / z - (content ? insetY : 0))
      return Object.entries(writes).map(([property, value]) => ({
        kind: 'style',
        path,
        property,
        value,
      }))
    }
    return {
      propose,
      dependent,
      path,
      minWidth,
      minHeight,
      maxWidth,
      maxHeight,
      item,
      rect,
      parent,
      absolute: css.position === 'absolute',
    }
  }
  function bounds(layers) {
    const x = Math.min(...layers.map(l => l.rect.x)),
      y = Math.min(...layers.map(l => l.rect.y))
    return new DOMRect(
      x,
      y,
      Math.max(...layers.map(l => l.rect.right)) - x,
      Math.max(...layers.map(l => l.rect.bottom)) - y,
    )
  }
  // The box a layer stands in, without the parent's borders. A parent at an
  // angle counts as the box around it.
  function inside(w, parent) {
    const el = w.element(parent),
      box = w.box(parent),
      z = w.zoom
    return angle(el)
      ? box
      : new DOMRect(
          box.x + el.clientLeft * z,
          box.y + el.clientTop * z,
          el.clientWidth * z,
          el.clientHeight * z,
        )
  }
  // Free movement needs every selected layer absolute under one parent.
  function movable(w, items) {
    return (
      items.length === w.session.selection().length &&
      items.length > 0 &&
      items.every(l => l.absolute && moveKey(l.parent) === moveKey(items[0].parent))
    )
  }
  const dimensions = (r, zoom) => ({
    kind: 'dimensions',
    x: r.x + r.width / 2,
    y: r.bottom + 10,
    text: round(r.width / zoom) + ' × ' + round(r.height / zoom),
  })

  // The group follows the pointer as one rectangle: snapped, limited, and
  // divided among its layers in proportion.
  function transforming(
    w,
    items,
    handle,
    x,
    y,
    refine,
    others,
    place = (i, rect) => items[i].propose(rect),
    frame = items[0].parent,
  ) {
    const group = bounds(items)
    // Limit the entire group before computing its anchored origin. Every
    // child must still fit its padding and borders at the resulting scale.
    const range = size => {
      const scale = l => group[size] / (l.rect[size] || 1)
      const min = Math.max(
        w.zoom,
        ...items.map(l => scale(l) * (size === 'width' ? l.minWidth : l.minHeight)),
      )
      const max = Math.min(
        ...items.map(l => scale(l) * (size === 'width' ? l.maxWidth : l.maxHeight)),
      )
      return { min, max }
    }
    const limits = { width: range('width'), height: range('height') }
    const dependent = items.some(l => l.dependent)
    let targets = [],
      lines = [],
      origin = new DOMRect(),
      last
    return {
      // Everything a click does not need is measured once the drag starts.
      start() {
        const siblings = lookup(w, items[0].parent)?.children ?? []
        targets = others
          ? others()
          : siblings.flatMap(i =>
              items.some(l => l.item === i) ? [] : (layer(w, i.path)?.rect ?? []),
            )
        origin = w.shell.querySelector('.canvas').getBoundingClientRect()
        // A move also snaps to its parent. A sibling wins a tie, and the guides
        // come last. Only the siblings have gaps to be equal to.
        lines = [
          ...targets,
          ...(!handle && w.element(frame) ? [inside(w, frame)] : []),
          ...snapLines(w, frame),
        ]
      },
      move(event, cx, cy) {
        let dx = cx - x,
          dy = cy - y
        // Shift keeps a move on the axis it has gone further along.
        if (!handle && event.shiftKey) {
          if (Math.abs(dx) < Math.abs(dy)) dx = 0
          else dy = 0
        }
        const solve = (constraints = limits) => {
          const result = transform(group, dx, dy, handle, lines, constraints, event)
          // An axis no line holds can settle on an equal gap.
          const gaps = handle
            ? undefined
            : [false, true].map(vertical => {
                if (result[vertical ? 'y' : 'x'] !== undefined) return
                const s = spacing(result.rect, targets, vertical)
                if (s) result.rect[vertical ? 'y' : 'x'] += s.delta
                return s?.gaps
              })
          const r = result.rect,
            sx = r.width / (group.width || 1),
            sy = r.height / (group.height || 1)
          const wanted = items.map(
            ({ rect }) =>
              new DOMRect(
                r.x + (rect.x - group.x) * sx,
                r.y + (rect.y - group.y) * sy,
                Math.max(w.zoom, rect.width * sx),
                Math.max(w.zoom, rect.height * sy),
              ),
          )
          const ops = wanted.flatMap((rect, i) => place(i, rect))
          // A content-sized layer decides its own size: play and measure.
          if (dependent) w.live.play(ops)
          return {
            result,
            ops,
            gaps,
            plans: items.map((l, i) => ({
              target: wanted[i],
              rect: l.dependent ? (w.live.box(l.path) ?? wanted[i]) : wanted[i],
            })),
          }
        }
        last = refine ? refine(solve, limits, event) : solve()
        return last.ops
      },
      marks() {
        if (!last) return []
        const { result, plans } = last
        const r = bounds(plans),
          marks = []
        if (result.x !== undefined)
          marks.push({ kind: 'guide', x: result.x, y: origin.y, width: 1, height: origin.height })
        if (result.y !== undefined)
          marks.push({ kind: 'guide', x: origin.x, y: result.y, width: origin.width, height: 1 })
        // One layer that moves at an angle shows its own size, turned with it, as at rest.
        const one =
          !handle && items.length === 1 && angle(w.element(items[0].path))
            ? sizeOf(w, items[0].path)
            : []
        marks.push(...(one.length ? one : [dimensions(r, w.zoom)]))
        // Show only the nearest unobstructed gap on each side. In a dense
        // grid the other labels overlap and add dozens of paints per move.
        const gaps = [Infinity, Infinity, Infinity, Infinity]
        for (const t of targets) {
          const left = r.left - t.right,
            right = t.left - r.right
          const above = r.top - t.bottom,
            below = t.top - r.bottom
          if (above <= 0 && below <= 0) {
            if (left > 0) gaps[0] = Math.min(gaps[0], left)
            if (right > 0) gaps[1] = Math.min(gaps[1], right)
          }
          if (left <= 0 && right <= 0) {
            if (above > 0) gaps[2] = Math.min(gaps[2], above)
            if (below > 0) gaps[3] = Math.min(gaps[3], below)
          }
        }
        // Equal gaps are marked one by one, in place of the nearest gap along their axis.
        last.gaps?.forEach((list, vertical) =>
          list?.forEach(g =>
            marks.push({
              kind: 'spacing',
              x: vertical ? g.x : g.x + g.width / 2,
              y: vertical ? g.y + g.height / 2 : g.y,
              text: round((vertical ? g.height : g.width) / w.zoom) + ' px',
            }),
          ),
        )
        gaps.forEach((gap, i) => {
          if (!Number.isFinite(gap) || last.gaps?.[i >> 1]) return
          marks.push({
            kind: 'spacing',
            x: i === 0 ? r.left - gap / 2 : i === 1 ? r.right + gap / 2 : r.x,
            y: i === 2 ? r.top - gap / 2 : i === 3 ? r.bottom + gap / 2 : r.y,
            text: round(gap / w.zoom) + ' px',
          })
        })
        return marks
      },
    }
  }
  const computed = (w, path) => {
    const el = w.element(path)
    return el && el.ownerDocument.defaultView.getComputedStyle(el)
  }
  const flex = (w, path) => !!computed(w, path)?.display.endsWith('flex')
  const inflow = (w, path) => !!w.box(path) && !/absolute|fixed/.test(computed(w, path).position)
  const style = (path, property, value) => ({ kind: 'style', path, property, value })
  const unset = (path, ...names) => names.map(name => style(path, name, null))

  // In-flow layers of an auto-layout parent take the slot nearest the
  // pointer: the real nodes move, so the siblings make room, and a live-only
  // translate keeps each dragged layer under the pointer. The parent is the
  // layers' own, or a frame they are dragged into. Slots are measured here, once.
  function slotting(w, parent, dragged, starts, x, y) {
    const holder = lookup(w, parent),
      css = computed(w, parent)
    const own = holder.children.includes(dragged[0])
    const vertical = css.flexDirection.startsWith('column')
    const reverse = css.flexDirection.endsWith('reverse') !== (!vertical && css.direction === 'rtl')
    const all = holder.children.filter(i => 'tagName' in i.node)
    const flow = all.filter(i => inflow(w, i.path)),
      rest = flow.filter(i => !dragged.includes(i))
    const slot = measureFlex(w, flow, css, dragged)
    // With Alt the layers stay where they are, so their duplicates take a slot among all of them.
    const copies = dragged.map(({ path }) => ({ kind: 'copy', path }))
    // The translate runs along the parent's axes, which its angle turns on screen.
    const spin = angle(w.element(parent))
    const shift = (dx, dy) => {
      const d = turn(-spin, dx, dy)
      return round(d.x / w.zoom) + 'px ' + round(d.y / w.zoom) + 'px'
    }
    let among
    // The layers' boxes in a slot, without the translate, and the ops that put them there.
    const slots = new Map()
    let shown = []
    return {
      start() {},
      move(e, cx, cy) {
        const copy = own && e.altKey
        // Alt can come after a reorder: the slots are those of the layers as they stood.
        if (copy && !among) {
          w.live.undo()
          among = measureFlex(w, flow, css)
        }
        const index = copy ? among(cx, cy) : slot(cx, cy)
        const id = copy ? -1 - index : index
        let found = slots.get(id)
        if (!found) {
          let ops
          const next = copy ? flow[index] : rest[index]
          if (copy) {
            const last = flow.at(-1),
              at = next ? { before: next.path } : last ? { after: last.path } : {}
            ops = [...copies, ...dragged.map(i => ({ kind: 'move', path: i.path, parent, ...at }))]
          } else if (own) {
            // Every place that changes hands gets its new layer, so the text
            // between two layers stays between two layers. Layers out of the
            // flow keep their order among the ones that stay.
            const others = all.filter(i => !dragged.includes(i))
            const to = next ? others.indexOf(next) : others.indexOf(rest.at(-1)) + 1
            const order = [...others.slice(0, to), ...dragged, ...others.slice(to)]
            const same = flow.every(
              (i, n) =>
                i === (n < index ? rest[n] : (dragged[n - index] ?? rest[n - dragged.length])),
            )
            ops = same
              ? []
              : all.flatMap((at, i) =>
                  order[i] === at
                    ? []
                    : [{ kind: 'move', path: order[i].path, parent, before: at.path }],
                )
          } else {
            // In front of the layer that has the slot, else behind the last one in the flow.
            const last = rest.at(-1),
              at = next ? { before: next.path } : last ? { after: last.path } : {}
            // An instance only moves its tag: its styles are its component's.
            ops = dragged.flatMap(i => [
              { kind: 'move', path: i.path, parent, ...at },
              ...(i.instancePath
                ? []
                : unset(i.path, 'position', 'left', 'top', 'right', 'bottom')),
            ])
          }
          w.live.play([
            ...ops,
            ...dragged.map(i => ({
              kind: 'style',
              path: i.path,
              property: 'translate',
              value: 'none',
              live: true,
            })),
          ])
          found = { ops, boxes: dragged.map((i, n) => w.live.box(i.path) ?? starts[n]) }
          slots.set(id, found)
        }
        shown = found.boxes
        return [
          ...found.ops,
          ...dragged.map((i, n) => ({
            kind: 'style',
            path: i.path,
            property: 'translate',
            live: true,
            value: shift(starts[n].x + cx - x - shown[n].x, starts[n].y + cy - y - shown[n].y),
          })),
        ]
      },
      // A 2 px line at the edge the layers are inserted at.
      marks() {
        if (!shown.length) return []
        const r = bounds(shown.map(rect => ({ rect })))
        return [
          vertical
            ? { kind: 'slot', x: r.x, y: (reverse ? r.bottom : r.y) - 1, width: r.width, height: 2 }
            : {
                kind: 'slot',
                x: (reverse ? r.right : r.x) - 1,
                y: r.y,
                width: 2,
                height: r.height,
              },
        ]
      },
    }
  }
  // Layers dragged into a frame without auto layout go to its end and stand
  // free at the pointer, snapping to the frame's children.
  function landing(w, target, items, x, y) {
    const into = items.flatMap(l => [
      { kind: 'move', path: l.path, parent: target },
      style(l.path, 'position', 'absolute'),
      ...unset(l.path, 'right', 'bottom'),
    ])
    // The frame's own axes, when it stands at an angle, and those the layers come from.
    const spin = angle(w.element(target)),
      was = angle(w.element(items[0].parent))
    if (computed(w, target).position === 'static') into.push(style(target, 'position', 'relative'))
    // Where each layer stands at 0,0 in the frame, whatever its margins and
    // the frame's borders and scroll: measured once, with the layers inside.
    w.live.play([
      ...into,
      ...items.flatMap(l => [style(l.path, 'left', '0px'), style(l.path, 'top', '0px')]),
    ])
    const zero = items.map(l => w.live.box(l.path) ?? l.rect)
    const others = lookup(w, target).children.flatMap(i =>
      'tagName' in i.node ? (w.box(i.path) ?? []) : [],
    )
    // A layer that turns as it lands gets another bounding box, around the
    // centre it had: that box is the one that snaps and follows the pointer.
    const landed =
      spin === was
        ? items
        : items.map((l, i) => {
            const r = l.rect,
              { width, height } = zero[i]
            return {
              ...l,
              rect: new DOMRect(
                r.x + (r.width - width) / 2,
                r.y + (r.height - height) / 2,
                width,
                height,
              ),
            }
          })
    const g = transforming(
      w,
      landed,
      '',
      x,
      y,
      undefined,
      () => others,
      (i, rect) => {
        const d = turn(-spin, rect.x - zero[i].x, rect.y - zero[i].y)
        return [
          style(items[i].path, 'left', round(d.x / w.zoom) + 'px'),
          style(items[i].path, 'top', round(d.y / w.zoom) + 'px'),
        ]
      },
      target,
    )
    g.start()
    return { ...g, move: (e, cx, cy) => [...into, ...g.move(e, cx, cy)] }
  }
  // Every drag of layers. They follow the pointer in their own parent until
  // it is over another frame that accepts them: then the real nodes move
  // there, in flow when the frame is auto layout and free when it is not.
  function moving(w, paths, x, y) {
    if (!paths.length || paths[0].length < 2) return
    const home = paths[0].slice(0, -1),
      holder = lookup(w, home)
    // Source order, whatever the order of the selection.
    const dragged =
      holder?.children.filter(i => paths.some(p => moveKey(p) === moveKey(i.path))) ?? []
    if (dragged.length !== paths.length || dragged.some(i => locked(w, i.path) || !w.box(i.path)))
      return
    // An instance has no layer: it reorders and enters auto layout only.
    const items = dragged.flatMap(i => layer(w, i.path) ?? []),
      plain = items.length === dragged.length
    const starts = dragged.map(i => w.box(i.path))
    // The hit test sees what is under the dragged layers.
    const base = dragged.map(i => ({
      kind: 'style',
      path: i.path,
      property: 'pointer-events',
      value: 'none',
      live: true,
    }))
    const gestures = new Map(),
      targets = new Map()
    let target = home,
      current
    function make(path) {
      const own = path === home
      if (own && plain && items.every(l => l.absolute)) return transforming(w, items, '', x, y)
      if (flex(w, path) && (!own || dragged.every(i => inflow(w, i.path))))
        return slotting(w, path, dragged, starts, x, y)
      if (!own) return landing(w, path, items, x, y)
    }
    // The nearest frame around the hit that takes the layers.
    function over(hit) {
      const id = moveKey(hit)
      if (!targets.has(id)) {
        let found
        for (let n = hit.length; n && !found; n--) {
          const path = hit.slice(0, n),
            name = moveKey(path)
          if (dragged.some(i => moveKey(path.slice(0, i.path.length)) === moveKey(i.path))) continue
          if (name === moveKey(home)) found = home
          else if (accepts(w, path) && (plain || flex(w, path))) found = path
        }
        targets.set(id, found)
      }
      return targets.get(id)
    }
    return {
      start() {
        current = make(home)
        current?.start()
        gestures.set(moveKey(home), current)
        w.live.play(base)
      },
      move(e, cx, cy) {
        // Space keeps the layers in their parent. Over empty canvas they stay in the last frame.
        const hit = w.space ? home : w.hit(cx, cy)
        target = (hit && over(hit)) || target
        const id = moveKey(target)
        if (!gestures.has(id)) {
          // A frame is measured as it stands without the layers.
          w.live.play(base)
          gestures.set(id, make(target))
        }
        current = gestures.get(id)
        const ops = current?.move(e, cx, cy) ?? []
        // Alt leaves the layers as they are and sends duplicates along. It is
        // read on every move, so it can be pressed and released on the way.
        const copy =
          e.altKey &&
          ops.some(o => o.kind !== 'style' || !o.live) &&
          !ops.some(o => o.kind === 'copy')
        return [
          ...base,
          ...(copy ? dragged.map(({ path }) => ({ kind: 'copy', path })) : []),
          ...ops,
        ]
      },
      marks() {
        const marks = current?.marks?.() ?? [],
          r = target === home ? undefined : w.box(target)
        if (r) marks.push({ kind: 'target', x: r.x, y: r.y, width: r.width, height: r.height })
        return marks
      },
    }
  }

  /* ── canvas/rotate ── */

  // A layer's own `rotate` in degrees. An inline box does not turn.
  const own = el => {
    const css = el.ownerDocument.defaultView.getComputedStyle(el)
    return css.display === 'inline' ? 0 : parseFloat(css.rotate) || 0
  }
  // Own rotate plus every ancestor's, degrees.
  function angle(el) {
    let sum = 0
    for (; el; el = el.parentElement) sum += own(el)
    return sum % 360
  }
  // Does the layer stand at an angle to its bounding box or to its parent's? A
  // turn that undoes the parent's leaves it straight on screen and askew still.
  const askew = el => !!(angle(el) || angle(el.parentElement))
  // What `read` measures with the layer and its ancestors standing straight:
  // the browser lays out with fractions that offsetLeft drops, and a bounding
  // box of a turned layer is rounded. Nothing is painted in between, and every
  // style attribute is put back as it was written.
  function level(el, read) {
    const turned = []
    for (let n = el; n; n = n.parentElement) if (own(n)) turned.push([n, n.getAttribute('style')])
    for (const [n] of turned) n.style.setProperty('rotate', 'none', 'important')
    try {
      return read()
    } finally {
      for (const [n, style] of turned)
        style === null ? n.removeAttribute('style') : n.setAttribute('style', style)
    }
  }
  // A layer's own border-box size with its fractions, which offsetWidth drops:
  // what its width and height compute to, with the padding and the borders a
  // content box leaves out.
  function extent(el) {
    const css = el.ownerDocument.defaultView.getComputedStyle(el),
      n = name => parseFloat(css.getPropertyValue(name))
    const side = (a, whole, ...sides) => {
      const v = n(a)
      return isNaN(v)
        ? whole
        : v +
            (css.boxSizing === 'content-box'
              ? sides.reduce((s, x) => s + n('padding-' + x) + n('border-' + x + '-width'), 0)
              : 0)
    }
    return {
      width: side('width', el.offsetWidth, 'left', 'right'),
      height: side('height', el.offsetHeight, 'top', 'bottom'),
    }
  }
  // A vector turned by an angle: CSS does the trigonometry.
  const turn = (deg, x, y) =>
    deg ? new DOMMatrix().rotate(deg).transformPoint({ x, y }) : { x, y }
  // The layer's own box in viewport pixels: it stands at `x`, `y` and is
  // turned by `angle` around its centre. A layer that stands straight has
  // the box it is measured with.
  function frameOf(w, path) {
    const r = w.box(path),
      el = w.element(path)
    if (!r) return
    const a = el ? angle(el) : 0,
      cx = r.x + r.width / 2,
      cy = r.y + r.height / 2
    if (!a || !el) return { x: r.x, y: r.y, cx, cy, width: r.width, height: r.height, angle: 0 }
    const size = extent(el),
      width = size.width * w.zoom,
      height = size.height * w.zoom
    return { x: cx - width / 2, y: cy - height / 2, cx, cy, width, height, angle: a }
  }
  // The size label of one layer, turned with it.
  function sizeOf(w, path) {
    const f = frameOf(w, path)
    return f
      ? [
          {
            ...dimensions(new DOMRect(f.x, f.y, f.width, f.height), w.zoom),
            frame: f.angle ? f : undefined,
          },
        ]
      : []
  }
  // The layers turn by the angle between the press and the pointer, seen from
  // the centre of the selection. Each turns around its own centre.
  function rotating(w, paths, x, y) {
    const items = paths.flatMap(p => (p.length > 1 && layer(w, p)) || [])
    if (!items.length || items.length !== paths.length) return
    const r = bounds(items),
      cx = r.x + r.width / 2,
      cy = r.y + r.height / 2
    const at = (px, py) => (Math.atan2(py - cy, px - cx) * 180) / Math.PI
    const starts = items.map(l => own(w.element(l.path)))
    return {
      start() {},
      move(e, px, py) {
        const by = at(px, py) - at(x, y),
          step = e.shiftKey ? 15 : 1
        return items.map((l, i) => {
          // Whole degrees, from -180 to 180. No rotation is no declaration.
          let a = (Math.round((starts[i] + by) / step) * step) % 360
          if (a > 180) a -= 360
          if (a <= -180) a += 360
          return { kind: 'style', path: l.path, property: 'rotate', value: a ? a + 'deg' : null }
        })
      },
    }
  }

  /* ── canvas/geometry ── */

  class Geometry {
    boards = []
    zoom = 1
    board(path) {
      return this.boards.find(b => b.item.path[0] === path[0])
    }
    // The board drawn last is on top.
    boardAt(x, y) {
      return this.boards.findLast(({ frame }) => {
        const r = frame.getBoundingClientRect()
        return x >= r.left && x < r.right && y >= r.top && y < r.bottom
      })
    }
    element(path) {
      return this.board(path)?.elements.get(path.join('.'))
    }
    box(path) {
      const el = this.element(path)
      // A layer being dragged can sit in another board than its path says.
      const b = el ? this.boards.find(b => b.doc === el.ownerDocument) : this.board(path)
      if (!b) return
      const f = b.frame.getBoundingClientRect()
      if (!el) return path.length === 1 ? f : undefined
      if (!el.getClientRects().length) return
      const r = el.getBoundingClientRect()
      return new DOMRect(
        f.x + r.x * this.zoom,
        f.y + r.y * this.zoom,
        r.width * this.zoom,
        r.height * this.zoom,
      )
    }
    screenToLocal(path, x, y) {
      const r = this.box(path),
        el = this.element(path)
      if (!r) return
      // A layer at an angle has its own axes: the point is measured from the
      // centre, which the layer shares with its bounding box, and turned back.
      const a = el ? angle(el) : 0,
        own = a && el ? extent(el) : { width: 0, height: 0 }
      const p = a
        ? turn(-a, x - r.x - r.width / 2, y - r.y - r.height / 2)
        : { x: x - r.x, y: y - r.y }
      return {
        x: p.x / this.zoom + (el ? own.width / 2 + el.scrollLeft - el.clientLeft : 0),
        y: p.y / this.zoom + (el ? own.height / 2 + el.scrollTop - el.clientTop : 0),
      }
    }
    hit(x, y) {
      const b = this.boardAt(x, y)
      if (!b) return
      const r = b.frame.getBoundingClientRect()
      const el = b.doc.elementFromPoint((x - r.x) / this.zoom, (y - r.y) / this.zoom)
      if (el?.closest('[inert]') || b.doc.body.firstElementChild?.hasAttribute('inert')) return
      // A live clone has no path: the layer around it answers.
      let node = el
      while (node && !b.paths.has(node)) node = node.parentElement
      const item = node && b.paths.get(node)
      return item?.instancePath ?? item?.path ?? b.item.path
    }
  }

  /* ── canvas/drag ── */

  // One pointer gesture at a time. Knows nothing about layers or source: the
  // handlers decide what a move shows and what a release writes.
  class DragController {
    state
    constructor(schedule, blocked) {
      this.schedule = schedule
      this.blocked = blocked
    }
    get active() {
      return !!this.state
    }
    // Another pointer releasing its own capture bubbles through the same target.
    lost = e => {
      const s = this.state
      if (s && e.pointerId === s.id && e.target === s.target) this.cancel()
    }
    // The target must belong to the document that received the press.
    begin(target, e, x, y, handlers) {
      this.cancel()
      target.setPointerCapture(e.pointerId)
      target.addEventListener('lostpointercapture', this.lost)
      this.state = { id: e.pointerId, target, x, y, handlers, started: false }
    }
    feed(e, x, y) {
      const s = this.state
      if (!s) return false
      if (this.blocked()) {
        this.cancel()
        return false
      }
      if (e.pointerId !== s.id) return true
      if (e.type === 'pointermove') {
        s.pending = { e, x, y }
        this.schedule()
      } else if (e.type === 'pointerup') {
        s.pending = { e, x, y }
        this.flush()
        if (this.state !== s) return true
        // Clear first: a handler may start another gesture or change the source.
        const held = this.release(s, false)
        if (held && s.started) s.handlers.commit(e)
        else if (held) s.handlers.click?.(e)
      } else if (e.type === 'pointercancel') this.cancel()
      return true
    }
    flush() {
      const s = this.state
      if (!s?.pending) return
      if (this.blocked()) return this.cancel()
      const { e, x, y } = s.pending
      s.pending = undefined
      if (!s.started) {
        if (Math.hypot(x - s.x, y - s.y) < 3) return
        s.started = true
        s.handlers.start?.()
      }
      s.handlers.move(e, x, y)
    }
    // Retaining capture keeps the rest of a cancelled press away from other layers.
    cancel(retain = false) {
      if (this.state) this.release(this.state, retain)
    }
    release(s, retain) {
      this.state = undefined
      s.target.removeEventListener('lostpointercapture', this.lost)
      const held = s.target.hasPointerCapture(s.id)
      if (held && !retain) s.target.releasePointerCapture(s.id)
      s.handlers.end?.()
      return held
    }
  }

  /* ── canvas/live ── */

  // Plays a list of instructions on the real layers and takes it back. The
  // boards' element maps are not touched, so every path keeps meaning the
  // tree as it was before the first play.
  class Live {
    inserted = []
    back = []
    last
    // The record that shows another value than the file.
    note
    // `follow` gives the instructions that others bring with them.
    constructor(w, follow = () => []) {
      this.w = w
      this.follow = follow
    }
    play(ops) {
      if (ops === this.last) return
      this.undo()
      this.last = ops
      const { w, back } = this
      const styled = new Set()
      // What stands where a layer was: its clone, or an empty text node.
      const stand = new Map()
      // What this play put in place: layers sent after one node keep list order.
      const placed = new Set()
      const at = (parent, { before, after }) => {
        const path = before ?? after,
          el = path && w.element(path),
          mark = el && stand.get(el)
        // After a copied layer is after the layer itself: its clone stands before it.
        let ref = before || mark?.nodeType === 3 ? (mark ?? el) : el
        if (ref?.parentNode !== parent) return null
        if (!before)
          do ref = ref.nextSibling
          while (ref && placed.has(ref))
        return ref
      }
      // Clones come first: they are the layers as they were before the list.
      for (const op of ops)
        if (op.kind === 'copy') {
          const el = w.element(op.path)
          // A board's duplicate has no frame before the source holds it: the
          // board itself shows where it lands.
          if (!el || stand.has(el) || op.path.length < 2) continue
          const clone = el.cloneNode(true)
          el.before(clone)
          stand.set(el, clone)
          back.push(() => clone.parentNode?.removeChild(clone))
        }
      for (const op of [...ops, ...this.follow(ops)]) {
        if (op.kind === 'copy') continue
        if (op.kind === 'note') {
          // Its comment in the view has the new value until the undo. One that is not there shows nothing.
          if (op.value)
            for (const { node, value } of noted(lookup(w, op.path).children, op.name)) {
              const show = (value, note) => {
                node.data = op.name + ' ' + value
                this.note = note
                w.invalidate()
              }
              show(op.value, op)
              back.push(() => show(value))
            }
          continue
        }
        if (op.kind === 'insert') {
          const parent = w.element(op.parent)
          if (!parent) continue
          const holder = parent.ownerDocument.createElement('template')
          holder.innerHTML = op.html
          const nodes = Array.from(holder.content.childNodes)
          this.inserted.push(
            ...nodes.filter(n => n instanceof parent.ownerDocument.defaultView.HTMLElement),
          )
          const ref = at(parent, op)
          for (const n of nodes) placed.add(n)
          parent.insertBefore(holder.content, ref)
          back.push(() => {
            for (const n of nodes) n.remove()
          })
          continue
        }
        const el = w.element(op.path)
        if (!el) continue
        if (op.kind === 'style') {
          if (!styled.has(el)) {
            styled.add(el)
            const text = el.getAttribute('style')
            // Chromium and WebKit keep style="" when a style write is followed by
            // removeAttribute alone, so the attribute is written first.
            back.push(() => {
              el.setAttribute('style', text ?? '')
              if (text === null) el.removeAttribute('style')
            })
          }
          if (op.value === null) el.style.removeProperty(op.property)
          else el.style.setProperty(op.property, op.value)
        } else if (op.kind === 'attr') {
          const old = el.getAttribute(op.name)
          back.push(() =>
            old === null ? el.removeAttribute(op.name) : el.setAttribute(op.name, old),
          )
          if (op.value === null) el.removeAttribute(op.name)
          else el.setAttribute(op.name, op.value)
        } else {
          const parent = w.element(op.parent)
          if (!parent || !el.parentNode) continue
          let mark = stand.get(el)
          if (!mark) {
            const made = (mark = el.ownerDocument.createTextNode(''))
            el.before(made)
            stand.set(el, made)
            back.push(() => made.remove())
          }
          const place = mark
          back.push(() => place.after(el))
          // Another board's document adopts the node.
          const ref = at(parent, op)
          placed.add(el)
          parent.insertBefore(el, ref)
        }
      }
    }
    // Back to the state before the first play.
    undo() {
      const { back } = this
      while (back.length) back.pop()()
      this.inserted.length = 0
      this.last = undefined
    }
    // Viewport pixels of the live element.
    box(path) {
      return this.w.box(path)
    }
  }

  /* ── workspace ── */

  // `path` is what a click selects; `hit` is the layer under the pointer.
  const registry = new WeakMap()
  function workspace(shell) {
    const value = registry.get(shell)
    if (!value) throw Error('Workspace unavailable')
    return value
  }
  class Workspace extends Geometry {
    commands = new Map()
    tool = 'Select'
    // Space is held.
    space = false
    // Shown or not: settings of the editor, which no file holds.
    guides = true
    rulers = false
    invalidate = () => {}
    fit = (_selection = false) => {}
    drag = new DragController(
      () => this.invalidate(),
      () => editingBlocked(this),
    )
    live = new Live(this, ops => follow(this.view, ops))
    view
    regions
    constructor(shell, session) {
      super()
      this.shell = shell
      this.session = session
      this.view = project(session.read())
      const region = key => shell.querySelector('.' + key)
      this.regions = {
        tools: region('tools'),
        layers: region('layers'),
        inspector: region('inspector'),
        assets: region('assets'),
        dialogs: region('dialogs'),
        svg: shell.querySelector('svg.overlay'),
      }
      registry.set(shell, this)
    }
    dispose = () => {
      registry.delete(this.shell)
      this.commands.clear()
    }
    register(order, command) {
      this.commands.set(command, order)
      return () => {
        this.commands.delete(command)
      }
    }
    route(input) {
      // Enter presses the button that has the focus.
      if (
        'key' in input.event &&
        input.event.key === 'Enter' &&
        input.event.target instanceof HTMLButtonElement
      )
        return false
      return [...this.commands].sort((a, b) => a[1] - b[1]).some(([cmd]) => cmd(input))
    }
    select(path, shift = false) {
      const old = this.session.selection()
      const rest = old.filter(p => p.join('.') !== path.join('.'))
      this.session.select(!shift ? [path] : rest.length === old.length ? [...old, path] : rest)
    }
  }

  /* ── canvas/gestures.mount ── */

  const gesturesMount = shell => gestures(workspace(shell))

  /* ── workspace/rulers ── */

  // The panel of a selected ruler guide: every guide of its frame, or of the
  // canvas. It stands in the place of the inspector's other parts.
  function panel(w, held) {
    const { inspector } = w.regions
    w.shell.addEventListener('inspect', () => {
      if (!held.now) return
      const { path } = held.now,
        { ruler } = read(w, path)
      const section = (name, axis, n = 0) =>
        el(
          'section',
          {},
          heading(
            name,
            button(
              `Add ${name.toLowerCase()} guide`,
              () => put(w, held, nowhere, { axis, at: 0, path }),
              'Plus',
            ),
          ),
          ...ruler.flatMap((g, index) => {
            if (g.axis !== axis) return []
            const was = String(g.at),
              input = el('input', { value: was, ariaLabel: axis.toUpperCase() })
            input.onkeydown = e => leave(e, input, was)
            input.onchange = () => {
              const at = Math.round(parseFloat(input.value))
              input.value = was
              if (Math.abs(at) < 1e15) put(w, held, { path, index }, { axis, at, path })
            }
            return row(
              el('small', {}, 'Guide ' + ++n),
              el('label', {}, el('span', { inert: true }, axis.toUpperCase()), input),
            )
          }),
        )
      inspector.replaceChildren(
        el(
          'div',
          { className: 'properties' },
          titled((path.length ? 'Frame' : 'Canvas') + ' ruler guides', 'Close', () =>
            w.session.select([]),
          ),
          section('Vertical', 'x'),
          section('Horizontal', 'y'),
        ),
      )
    })
  }

  /* ── canvas/rulers ── */

  // The smallest step whose marks stand 50 px apart on screen.
  const step = zoom =>
    [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000].find(n => n * zoom >= 50)

  // The rulers along the top and the left of the canvas. The left one is drawn
  // as the top one is and turned, so it runs from the bottom up.
  function rulers(w, held) {
    const { shell } = w,
      host = shell.querySelector('.canvas')
    // WebKit clips at the padding: the inner element keeps the marks out of the corner.
    const svg = (side, turn = '') =>
      `<svg class="ruler ${side}" aria-hidden="true" font-size="10" text-anchor="middle" shape-rendering="crispEdges"><svg><g ${turn}/></svg></svg>`
    host.insertAdjacentHTML('beforeend', svg('top') + svg('left', 'transform="rotate(-90)"'))
    const nodes = [...host.querySelectorAll('.ruler')],
      groups = nodes.map(node => node.querySelector('g')),
      drawn = []
    // A press pulls a guide out, and does not reach what lies under the ruler.
    nodes.forEach((node, i) => (node.onpointerdown = e => pull(w, held, e, i ? 'x' : 'y')))
    shell.addEventListener('geometry', () => {
      if (!w.rulers) return
      const paths = w.session.selection(),
        boxes = paths.flatMap(p => w.box(p) ?? [])
      const canvas = host.getBoundingClientRect(),
        by = step(w.zoom),
        gap = by * w.zoom
      // Zero is the corner of the board of what is selected, a layer or a guide.
      const guide = held.now,
        path = guide?.path ?? paths[0],
        own = guide && place(w, guide.path)
      const zero = place(w, (path ?? []).slice(0, 1)) ?? place(w, [])
      groups.forEach((group, i) => {
        const [axis, size, sign] = i ? ['y', 'height', -1] : ['x', 'width', 1]
        // Both start beside the corner they share, 20 px from the edge.
        const start = canvas[axis] + 20,
          origin = zero[axis] - start
        const ends = []
        let html = ''
        // The number of an end stands 6 px outside the range; a digit is 6 px wide.
        const end = (edge, side, kind) => {
          const text = String(round((edge - zero[axis]) / w.zoom))
          const at = edge - start + side * (6 + 3 * text.length)
          ends.push(at)
          html += `<text class="${kind}" x="${sign * at}" y="11">${text}</text>`
        }
        if (boxes.length) {
          const low = Math.min(...boxes.map(b => b[axis])),
            high = Math.max(...boxes.map(b => b[axis] + b[size]))
          html += `<rect x="${sign * ((i ? high : low) - start)}" width="${high - low}" height="20"/>`
          end(low, -1, 'end')
          end(high, 1, 'end')
        }
        if (own && !own.angle && guide.axis === axis) {
          const at = own[axis] + guide.at * w.zoom
          // The line goes on over the ruler.
          html += `<path class="line ${held.drag ? (guide.path.length ? 'dots' : '') : 'on'}" d="M${sign * (at - start)} 0v20"/>`
          end(at, sign, 'red')
        }
        for (let n = Math.ceil(-origin / gap); n * gap + origin < canvas[size]; n++) {
          // On a whole pixel, or WebKit fills those on both sides of the edge.
          const at = Math.floor(n * gap + origin) + 0.5
          // A mark fades over the last 40 px before the corner, and from 80 px to 40 px of such a number.
          const opacity = Math.min(1, at / 40, ...ends.map(end => Math.abs(end - at) / 40 - 1))
          if (opacity > 0)
            html += `<g opacity="${opacity}" transform="translate(${sign * at})"><path d="M-.5 15h1v4h-1z"/><text y="11">${n * by}</text></g>`
        }
        if (html !== drawn[i]) group.innerHTML = drawn[i] = html
      })
    })
  }

  /* ── canvas/guides.mount ── */

  const guidesMount = shell => {
    const w = workspace(shell),
      held = {}
    const stop = guides(w, held)
    rulers(w, held)
    panel(w, held)
    return stop
  }

  /* ── library/assets ── */

  // A component as plain elements. The shadow root around it keeps the editor's styles out.
  function render(item) {
    if ('value' in item.node) return document.createTextNode(item.node.value)
    if (!('tagName' in item.node) || !['div', 'span'].includes(item.node.tagName))
      return document.createComment('')
    const node = document.createElement(item.node.tagName)
    node.style.boxSizing = 'border-box'
    for (const a of item.node.attrs)
      if (['hidden', 'title', 'inert'].includes(a.name)) node.setAttribute(a.name, a.value)
    for (const d of item.styles) node.style.setProperty(d.property, d.value)
    item.children.forEach(c => node.append(render(c)))
    extensions.forEach(e => e.render?.(item, node))
    if (node.hidden) node.style.display = 'none'
    return node
  }
  // The Assets panel: a row per component to insert, edit or delete.
  function assetsPanel(w, error, isolation, variantDialog) {
    const s = w.session,
      root = w.regions.assets
    const search = el('input', {
        ariaLabel: 'Search assets',
        placeholder: 'Search assets',
        oninput: list,
      }),
      rows = el('div')
    root.append(el('label', { className: 'search' }, icon('Search'), search), rows)
    // A preview has no size until its panel opens. The observer reports it then, and after each change.
    const fit = new ResizeObserver(entries => {
      for (const {
        target,
        borderBoxSize: [box],
      } of entries)
        target.style.scale = String(Math.min(1, 48 / box.inlineSize, 48 / box.blockSize))
    })
    function insert(name, x, y) {
      const path = s.selection().at(-1),
        parent = (path && w.board(path)?.item) ?? w.boards[0]?.item
      if (!parent || !('tagName' in parent.node) || parent.instancePath)
        throw Error('Select an authored artboard first')
      const local = x === undefined ? undefined : w.screenToLocal(parent.path, x, y)
      const pos = parent.node.sourceCodeLocation.endTag.startOffset
      const text =
        '<ui-use component="' +
        escapeAttribute(name) +
        '"' +
        (local
          ? ' style="position:absolute;left:' +
            Math.max(0, Math.round(local.x)) +
            'px;top:' +
            Math.max(0, Math.round(local.y)) +
            'px"'
          : '') +
        '></ui-use>'
      s.apply(s.read(), [insertAt(pos, text)], [parent.path])
    }
    // Pressed, the button inserts. Dragged onto a board, it inserts there.
    function insertButton(name) {
      const b = button(name, () => {}, '')
      b.title = b.ariaLabel = 'Insert ' + name
      let start,
        moved = false
      b.onpointerdown = e => {
        if (e.button) return
        start = e
        moved = false
        b.setPointerCapture(e.pointerId)
      }
      b.onpointermove = e => {
        if (
          b.hasPointerCapture(e.pointerId) &&
          Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) > 4
        )
          moved = true
      }
      b.onpointerup = ({ clientX: x, clientY: y }) => {
        // A board can reach under the panels, where it takes no drop.
        if (!moved || !document.elementFromPoint(x, y)?.closest('.canvas')) return
        const board = w.boardAt(x, y)
        if (board) {
          s.select([board.item.path])
          error(() => insert(name, x, y))
        }
      }
      // A drag may end in a click. One from the keyboard has no detail.
      b.onclick = e => {
        if (!moved || !e.detail) error(() => insert(name))
      }
      return b
    }
    function list() {
      fit.disconnect()
      const query = search.value.toLowerCase()
      rows.replaceChildren(
        ...[...library(w.view)]
          .filter(([name]) => name.includes(query))
          .map(([name, main]) => {
            const content = el('div'),
              preview = el('div', { className: 'asset-preview', ariaLabel: name + ' preview' })
            content.style.cssText =
              'position:absolute;left:50%;top:50%;translate:-50% -50%;width:max-content;font:16px system-ui'
            content.append(render(sample(w.view, main)))
            preview.attachShadow({ mode: 'open' }).append(content)
            fit.observe(content)
            return el(
              'div',
              { className: 'component-asset' },
              insertButton(name),
              preview,
              button('Edit main ' + name, () => error(() => isolation(main)), 'Design'),
              button('Variants ' + name, () => error(() => variantDialog(main)), 'Component'),
              button(
                'Delete main ' + name,
                () => error(() => s.apply(s.read(), [range(main)])),
                'Trash',
              ),
            )
          }),
      )
      if (!rows.childElementCount) rows.textContent = 'No matching components'
    }
    // Drawing parses every component. A panel that is closed waits until it opens.
    let stale = true
    const update = () => {
      if (!stale || root.closest('[hidden]')) return
      stale = false
      list()
    }
    const opened = new ResizeObserver(update)
    opened.observe(root)
    const stop = s.onChange(() => {
      stale = true
      update()
    })
    return () => {
      stop()
      opened.disconnect()
      fit.disconnect()
      root.replaceChildren()
    }
  }

  /* ── canvas/viewer ── */

  function createFrame(root) {
    const frame = document.createElement('iframe')
    frame.title = 'Artboard'
    // WebKit runs no listener of ours in a frame without allow-scripts. The policy
    // below still keeps every script of a design from running.
    frame.sandbox.add('allow-same-origin', 'allow-scripts')
    frame.style.border = '0'
    root.append(frame)
    const doc = frame.contentDocument
    const policy = doc.createElement('meta')
    policy.httpEquiv = 'Content-Security-Policy'
    policy.content =
      "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"
    const style = doc.createElement('style')
    style.textContent =
      'body{margin:0;font:16px system-ui} *{box-sizing:border-box}[hidden]{display:none!important}'
    doc.head.append(policy, style)
    const paths = new WeakMap()
    const elements = new Map()
    function render(item) {
      const { node } = item
      if ('value' in node) return doc.createTextNode(node.value)
      if (!('tagName' in node)) return doc.createComment('data' in node ? node.data : '')
      if (node.tagName !== 'div' && node.tagName !== 'span') return doc.createDocumentFragment()
      const element = doc.createElement(node.tagName)
      paths.set(element, item)
      elements.set(item.path.join('.'), element)
      for (const { name, value } of node.attrs)
        if (['id', 'title', 'hidden', 'inert'].includes(name)) element.setAttribute(name, value)
      for (const { property, value } of item.styles) element.style.setProperty(property, value)
      for (const child of item.children) element.append(render(child))
      for (const extension of extensions) extension.render?.(item, element)
      return element
    }
    function draw(items) {
      elements.clear()
      doc.body.replaceChildren(...items.map(render))
    }
    return { frame, doc, draw, elements, paths }
  }

  /* ── library/dialogs ── */

  const dialogsKey = item => item.path.join('.')
  const field = (name, control) => el('label', {}, name, control)
  const texts = item => item.children.flatMap(c => ('value' in c.node ? [c.node] : []))

  // A component on the white of a board, centred and scaled to fit.
  function preview(parent) {
    const { frame, doc, draw } = createFrame(parent),
      { style } = doc.body
    frame.inert = true
    style.cssText = 'height:100vh;display:grid;place-content:center;overflow:hidden'
    return (view, main) => {
      draw([sample(view, main)])
      const { offsetWidth, offsetHeight } = doc.body.firstElementChild
      style.scale = String(
        Math.min(
          1,
          (frame.clientWidth - 16) / offsetWidth,
          (frame.clientHeight - 16) / offsetHeight,
        ),
      )
    }
  }

  // The two component dialogs: a main's content, and its variants.
  function componentDialogs(w, error) {
    const s = w.session
    let dialog
    // Out of the page at once: the close event, for Escape, comes a moment later.
    function close() {
      dialog?.close()
      dialog?.remove()
    }
    function open(title, closeName, body, ...actions) {
      close()
      const d = (dialog = el(
        'dialog',
        {
          ariaLabel: title,
          onclose() {
            d.remove()
            // A closed dialog lets go of the source it was opened with.
            if (dialog === d) dialog = undefined
          },
        },
        titled(title, closeName, close),
        body,
        el('div', { className: 'foot' }, ...actions),
      ))
      w.regions.dialogs.append(d)
      d.showModal()
    }
    // A form, so Enter in a field does the same as the button.
    const action = (name, run, ...fields) =>
      el(
        'form',
        {
          className: 'action',
          onsubmit: e => {
            e.preventDefault()
            error(run)
          },
        },
        ...fields,
        el('button', {}, name),
      )
    const apply = (...edit) => {
      s.apply(...edit)
      close()
    }

    function edit(main) {
      if (!('tagName' in main.node)) return
      const before = s.read(),
        loc = main.node.sourceCodeLocation
      const start = loc.startTag.endOffset,
        end = loc.endTag.startOffset
      let raw = before.slice(start, end)
      const html = () => patch(before, [{ start, end, text: raw }])
      const target = (source = html()) =>
        [...walk(project(source).roots)].find(i => dialogsKey(i) === targets.value)
      const draw = () => show(project(html()), main)
      // Takes over a changed document: the draft is the part inside this main.
      function take(source) {
        raw = draft.value = source.slice(start, end + source.length - before.length)
        draw()
      }

      const draft = el('textarea', {
        ariaLabel: 'Main HTML',
        value: raw,
        spellcheck: false,
        oninput: () =>
          error(() => {
            raw = draft.value
            draw()
          }),
      })
      const targets = select(
        'Property target',
        [...walk(main.children)].flatMap(i =>
          'tagName' in i.node
            ? [
                {
                  value: dialogsKey(i),
                  text:
                    i.node.tagName +
                    ' · ' +
                    (attr(i, 'title') ?? attr(i, 'component') ?? dialogsKey(i)),
                },
              ]
            : [],
        ),
        '',
        () => error(sync),
      )
      targets.selectedIndex = 0
      const label = el('input'),
        radius = el('input'),
        fill = el('input'),
        padding = el('input')
      const styles = [
        [radius, 'border-radius'],
        [fill, 'background-color'],
        [padding, 'padding'],
      ]
      function sync() {
        const item = target()
        label.value = texts(item)
          .map(t => t.value)
          .join('')
        for (const [input, property] of styles)
          input.value = item.styles.find(d => d.property === property)?.value ?? ''
      }
      function update() {
        let source = html()
        const item = target(),
          { node } = item
        if (
          'tagName' in node &&
          node.tagName === 'span' &&
          !item.children.some(c => 'tagName' in c.node)
        ) {
          const inside = node.sourceCodeLocation.startTag.endOffset,
            text = escapeText(label.value),
            old = texts(item)
          source = patch(
            source,
            old.length
              ? old.map((t, i) => ({
                  start: t.sourceCodeLocation.startOffset,
                  end: t.sourceCodeLocation.endOffset,
                  text: i ? '' : text,
                }))
              : [insertAt(inside, text)],
          )
        }
        for (const [input, property] of styles)
          if (input.value)
            source = patch(source, [stylePatch(target(source), property, input.value)])
        project(source)
        take(source)
      }

      const others = [...library(w.view).keys()].filter(k => k !== nameOf(main))
      const nested = select(
        'Nested component',
        others.map(value => ({ value })),
        others[0],
        () => {},
      )
      function insert() {
        if (!nested.value) throw Error('Create another component first')
        const { node } = target()
        if (!('tagName' in node) || node.tagName !== 'div') throw Error('Select a frame target')
        const at = node.sourceCodeLocation.endTag.startOffset
        const source = patch(html(), [
          insertAt(at, '<ui-use component="' + nested.value + '"></ui-use>'),
        ])
        project(source)
        take(source)
      }

      const kind = select(
          'Property kind',
          ['slot', 'toggle', 'swap'].map(value => ({ value })),
          'slot',
          () => {},
        ),
        name = el('input')
      function expose() {
        if (raw !== before.slice(start, end))
          throw Error('Apply main changes before exposing another property')
        take(patch(before, [attribute(target(), kind.value, name.value)]))
      }

      const save = el(
        'button',
        {
          type: 'button',
          className: 'primary',
          onclick: () =>
            error(() => {
              draw()
              apply(before, [{ start, end, text: raw }], s.selection())
            }),
        },
        'Apply main',
      )
      const left = el('div')
      open(
        'Edit main · ' + nameOf(main),
        'Cancel',
        el(
          'div',
          { className: 'main-editor' },
          left,
          el(
            'div',
            {},
            action(
              'Update selected layer',
              update,
              field('Property target', targets),
              field('Main label', label),
              field('Main radius', radius),
              field('Main fill', fill),
              field('Main padding', padding),
            ),
            action('Insert nested component', insert, field('Nested component', nested)),
            action(
              'Expose property',
              expose,
              field('Property kind', kind),
              field('Property name', name),
            ),
          ),
        ),
        save,
      )
      const show = preview(left)
      left.append(draft)
      error(draw)
      sync()
      draft.focus()
    }

    function variantDialog(main) {
      const before = s.read(),
        id = attr(main, 'id'),
        all = variants(main)
      const toPrimary = new Map([
          ['of', null],
          ['id', id],
        ]),
        toAlternative = new Map([
          ['id', null],
          ['of', id],
        ])
      // The text of one template in a changed document where nothing before it changed.
      const cut = (html, { node }) =>
        html.slice(
          node.sourceCodeLocation.startOffset,
          node.sourceCodeLocation.endOffset + html.length - before.length,
        )
      // Edits from the end of the file, so the offsets before them stay right.
      function editAll(changes) {
        let html = before
        const at = item => item.node.sourceCodeLocation.startOffset
        for (const [item, values] of changes.sort(([a], [b]) => at(b) - at(a)))
          html = editAttributes(html, item, values)
        apply(before, [replaceAllSource(before, html)], s.selection())
      }

      const axis = el('input', { value: 'size' }),
        value = el('input', { value: 'small' }),
        newName = el('input')
      const oldValue = el('input'),
        newValue = el('input')
      const tuple = el('input', {
        value: variantsAxes(main)
          .map(k => k + '=' + attr(main, k))
          .join(','),
      })
      const others = [...library(w.view)].flatMap(([value, other]) =>
        other !== main && variants(other).length === 1 ? [{ value }] : [],
      )
      const combine = select('Combine component', others, others[0]?.value, () => {})
      function addAxis() {
        if (!validAxis(axis.value) || variantsAxes(main).includes(axis.value))
          throw Error('Invalid or existing axis name')
        editAll(all.map(v => [v, new Map([[axis.value, value.value]])]))
      }
      function addVariant() {
        if (!variantsAxes(main).length) throw Error('Add an axis first')
        const html = editAttributes(
          before,
          main,
          new Map([...toAlternative, ...parseTuple(main, tuple.value)]),
        )
        apply(before, [insertAt(before.length, cut(html, main))])
      }
      function combineAsVariant() {
        const other = library(w.view).get(combine.value)
        if (!other) throw Error('Choose another component')
        const values = parseTuple(main, tuple.value)
        const uses = new Set(
          [...walk(project(before).roots)]
            .map(sourceOf)
            .filter(i => attr(i, 'component') === combine.value),
        )
        const dropped = variantsAxes(other)
          .filter(k => !values.has(k))
          .map(k => [k, null])
        editAll([
          ...[...uses].map(use => [use, new Map([['component', id], ...values])]),
          [other, new Map([...toAlternative, ...dropped, ...values])],
        ])
      }

      const grid = el('div', { className: 'variant-grid' })
      open(
        'Variants · ' + id,
        'Close variants',
        el(
          'div',
          {},
          grid,
          el(
            'div',
            { className: 'axis-tools' },
            el('h4', {}, 'Axes'),
            action('Add axis', addAxis, field('Axis name', axis), field('Axis value', value)),
            action(
              'Rename axis',
              () => {
                renameAxis(s, w.view, main, axis.value, newName.value)
                close()
              },
              field('New axis name', newName),
            ),
            action(
              'Rename value',
              () => {
                renameValue(s, w.view, main, axis.value, oldValue.value, newValue.value)
                close()
              },
              field('Old axis value', oldValue),
              field('New axis value', newValue),
            ),
            el('h4', {}, 'New variant'),
            action('Add variant', addVariant, field('New tuple', tuple)),
            action('Combine as variant', combineAsVariant, field('Combine component', combine)),
          ),
        ),
      )
      for (const v of all) {
        const cell = el('section'),
          label =
            variantsAxes(main)
              .map(k => k + ': ' + attr(v, k))
              .join(' · ') || 'Default'
        const act = (text, run) =>
          el(
            'button',
            {
              type: 'button',
              ariaLabel: text + ' ' + label,
              title: text + ' ' + label,
              onclick: () => error(run),
            },
            text,
          )
        grid.append(cell)
        preview(cell)(w.view, v)
        cell.append(
          el('strong', { title: label }, label),
          el(
            'div',
            {},
            act('Edit', () => edit(v)),
            ...(v === main
              ? []
              : [
                  act('Make default', () =>
                    apply(before, [
                      range(main, cut(editAttributes(before, v, toPrimary), v)),
                      range(v, cut(editAttributes(before, main, toAlternative), main)),
                    ]),
                  ),
                  act('Remove', () => apply(before, [range(v)])),
                ]),
          ),
        )
      }
    }
    return { edit, variants: variantDialog, dispose: close }
  }

  /* ── library/instance ── */

  // The inspector's part for components: an instance's controls, or Create component.
  function instanceControls(w, error, isolation) {
    const s = w.session,
      { inspector } = w.regions
    const action = (name, run, glyph) => button(name, () => error(run), glyph)
    let parts = []
    function inspect() {
      parts = []
      const heading = inspector.querySelector('h3'),
        paths = s.selection(),
        chosen = paths.length === 1 && lookup(w, paths[0])
      if (!chosen) return
      // A layer inside an instance shows the instance it belongs to.
      const item = chosen.instancePath ? lookup(w, chosen.instancePath) : chosen,
        use = sourceOf(item)
      const name = attr(use, 'component'),
        family = name && library(w.view).get(name)
      if (family) parts = controls(family, item, use)
      else if ('tagName' in item.node && ['div', 'span'].includes(item.node.tagName))
        parts = [action('Create component', () => createComponent(s, w.view, item), 'Assets')]
      heading.append(...parts.filter(p => p.matches('button')))
      heading.after(...parts.filter(p => p.matches('section')))
    }
    function controls(family, item, use) {
      const main = selectVariant(family, use),
        props = componentProperties(main)
      const changed = props.filter(p => attr(use, p.name) !== undefined)
      const reset = action(
        'Reset all overrides',
        () =>
          s.apply(
            s.read(),
            changed.map(p => attribute(use, p.name, null)),
            [item.path],
          ),
        'Undo',
      )
      reset.disabled = !changed.length
      const line = (name, control, ...actions) =>
        row(el('span', { title: name }, name), control, ...actions)
      return [
        action('Go to main', () => isolation(main), 'Component'),
        reset,
        action('Detach instance', () => detach(s, item), 'Detach'),
        el(
          'section',
          { className: 'component-controls' },
          el('p', {}, icon('Component'), attr(use, 'component')),
          ...variantsAxes(family).map(key =>
            line(
              key,
              select(
                'Variant ' + key,
                [...new Set(variants(family).map(v => attr(v, key)))].map(value => ({ value })),
                attr(main, key),
                value => error(() => switchVariant(s, family, use, key, value)),
              ),
            ),
          ),
          ...props.map(p => {
            const value = attr(use, p.name) ?? p.value,
              write = value => error(() => override(s, item, p.name, value))
            const control =
              p.kind === 'slot'
                ? text(p.name, value, write)
                : select(
                    p.name,
                    (p.kind === 'toggle' ? ['true', 'false'] : [...library(w.view).keys()]).map(
                      value => ({ value }),
                    ),
                    value,
                    write,
                  )
            return changed.includes(p)
              ? line(
                  p.name,
                  control,
                  button('Reset ' + p.name, () => write(null), 'Undo'),
                )
              : line(p.name, control)
          }),
        ),
      ]
    }
    function text(name, value, write) {
      const input = el('input', { ariaLabel: name, value })
      input.onchange = () => write(input.value)
      input.onkeydown = e => leave(e, input, value)
      return input
    }
    w.shell.addEventListener('inspect', inspect)
    return () => {
      w.shell.removeEventListener('inspect', inspect)
      parts.forEach(p => p.remove())
    }
  }

  /* ── library/components.mount ── */

  function componentsMount(shell) {
    const w = workspace(shell),
      status = el('p', { className: 'component-status', role: 'status' })
    const guard = guarded(w.regions.dialogs, status)
    const { edit, variants, dispose } = componentDialogs(w, guard)
    const stops = [instanceControls(w, guard, edit), assetsPanel(w, guard, edit, variants), dispose]
    return () => {
      stops.forEach(stop => stop())
      status.remove()
    }
  }

  /* ── library/bindings ── */

  function bind(item, key, name) {
    return key.startsWith('bind-')
      ? attribute(item, key, name)
      : stylePatch(item, key, 'var(' + name + ')')
  }
  function bound(item, key) {
    return key.startsWith('bind-')
      ? attr(item, key)
      : alias(item.styles.find(d => d.property === key)?.value ?? '')
  }
  function unbind(item, key, model, fallback = false) {
    const name = bound(item, key)
    if (!name) return []
    const value = resolve(model, name, resolved(item)?.scope)
    if (!key.startsWith('bind-')) return [stylePatch(item, key, value)]
    const edits = [attribute(item, key, null)]
    if (!fallback && key === 'bind-text') {
      const loc = item.node.sourceCodeLocation
      if (!('startTag' in loc) || !loc.startTag || !loc.endTag) throw Error('Missing element range')
      edits.push({
        start: loc.startTag.endOffset,
        end: loc.endTag.startOffset,
        text: escapeText(value.slice(1, -1)),
      })
    }
    if (!fallback && key === 'bind-visible')
      edits.push(attribute(item, 'hidden', value === 'false' ? '' : null))
    return edits
  }

  /* ── library/variables.mount ── */

  const properties = [
    ['Fill', 'background-color'],
    ['Stroke', 'border-color'],
    ['Width', 'width'],
    ['Height', 'height'],
    ['Gap', 'gap'],
    ['Padding', 'padding'],
    ['Text', 'bind-text'],
    ['Visibility', 'bind-visible'],
  ]
  const samples = { color: '#245bdd', number: '12px', string: '"Text"', boolean: 'true' }

  function variablesMount(shell) {
    const w = workspace(shell),
      { session } = w,
      { inspector, dialogs } = w.regions
    const status = el('p', { role: 'alert' })
    const attempt = guarded(dialogs, status)
    function apply(edits) {
      const before = session.read()
      if (shell.querySelector('.studio')?.inert)
        throw Error('Apply or restore the source draft first')
      if (before.startsWith('\uFEFF'))
        edits = edits.map(e => (e.start === 0 && e.end === 0 ? { ...e, start: 1, end: 1 } : e))
      const old = w.view,
        next = project(patch(before, edits)),
        items = [...walk(next.roots)]
      // An edit can add or drop a style element, which moves the layers' paths.
      const selection = session.selection().flatMap(path => {
        if (next.roots.length === old.roots.length) return [path]
        if (edits.every(e => e.start === e.end && e.start <= 1))
          return [[path[0] + next.roots.length - old.roots.length, ...path.slice(1)]]
        const item = lookup(w, path)
        let offset = item && sourceOf(item).node.sourceCodeLocation?.startOffset
        if (offset === undefined) return []
        const start = offset
        for (const edit of edits) {
          if (edit.end <= start) offset += edit.text.length - (edit.end - edit.start)
          else if (edit.start < start) return []
        }
        const found = items.find(
          i =>
            sourceOf(i).node.sourceCodeLocation?.startOffset === offset &&
            !!i.instancePath === !!item?.instancePath,
        )
        return found ? [found.path] : []
      })
      session.apply(before, edits, selection)
    }
    const press = (name, run, glyph) => button(name, () => attempt(run), glyph)
    const swatch = color => {
      const s = el('span', { className: 'swatch' })
      s.style.background = color
      return s
    }
    const input = (name, value = '', placeholder = '') =>
      el('input', {
        title: name,
        ariaLabel: name,
        value,
        placeholder,
        required: true,
        spellcheck: false,
      })

    // The dialog: what is typed into search and the two forms outlives a change,
    // only the tables between them are drawn again.
    const find = input('Search variables', '', 'Search'),
      filter = select('Collection', [], '', draw)
    const tables = el('div', { className: 'tables' })
    const name = input('New variable name', '', '--name'),
      value = input('New variable value', samples.color)
    const type = select(
      'Variable type',
      Object.keys(samples).map(value => ({ value })),
      'color',
      t => {
        value.value = samples[t]
      },
    )
    const modeName = input('New mode name', '', 'mode'),
      modeGroup = select('Mode collection', [], '', () => {})
    const form = (title, run, ...fields) =>
      el(
        'form',
        {
          onsubmit(e) {
            e.preventDefault()
            attempt(() => run(tokens(w.view)))
          },
        },
        ...fields,
        el('button', {}, title),
      )
    const dialog = el(
      'dialog',
      {
        className: 'variables-dialog',
        ariaLabel: 'Variables',
        onclose: () => tables.replaceChildren(),
      },
      titled('Variables', 'Close variables', () => dialog.close()),
      el('div', { className: 'find' }, el('label', {}, icon('Search'), find), filter),
      tables,
      form(
        'Create variable',
        model => {
          if (model.defaults.has(name.value)) throw Error('Variable already exists')
          apply([setValue(model, name.value, value.value)])
          name.value = ''
        },
        name,
        value,
        type,
      ),
      form(
        'Create mode',
        model => {
          if (!modePattern.test(modeName.value) || modeName.value === 'default')
            throw Error('Choose a lowercase mode name')
          if (model.modes.get(modeGroup.value)?.has(modeName.value))
            throw Error('Mode already exists')
          const first = [...model.defaults.values()].find(v => v.collection === modeGroup.value)
          if (!first) throw Error('Create a variable in this collection first')
          apply([setValue(model, first.name, first.value, modeName.value)])
          modeName.value = ''
        },
        modeName,
        modeGroup,
      ),
    )
    dialogs.append(dialog)
    find.oninput = draw

    // The timer of a draw that is due.
    let late = 0
    function draw() {
      clearTimeout(late)
      late = 0
      const model = tokens(w.view),
        groups = [...new Set([...model.defaults.keys()].map(collection))]
      for (const [s, all] of [
        [filter, true],
        [modeGroup, false],
      ]) {
        const chosen = s.value
        fill(s, [
          ...(all ? [{ value: '', text: 'All collections' }] : []),
          ...groups.map(value => ({ value })),
        ])
        s.value = groups.includes(chosen) ? chosen : (s.options[0]?.value ?? '')
      }
      // The control in use keeps the focus: it has the same place in the new tables.
      const controls = () => [...tables.querySelectorAll('input,select,button')]
      const at = controls().indexOf(document.activeElement)
      tables.replaceChildren(
        ...groups.filter(g => !filter.value || g === filter.value).flatMap(g => table(model, g)),
      )
      if (!tables.firstChild) tables.append(el('p', {}, 'No variables'))
      controls()[at]?.focus()
    }
    function table(model, group) {
      const modes = ['default', ...(model.modes.get(group) ?? [])]
      const names = [...model.defaults.keys()].filter(
        n => collection(n) === group && n.includes(find.value.trim().toLowerCase()),
      )
      if (!names.length) return []
      const root = el(
        'section',
        {},
        el(
          'div',
          {},
          el('h4', {}, 'Name', el('small', {}, group)),
          ...modes.map(m => el('h4', {}, m)),
        ),
        ...names.map(n => line(model, n, modes)),
      )
      root.style.setProperty('--modes', String(modes.length))
      return [root]
    }
    function line(model, name, modes) {
      const entry = model.defaults.get(name),
        type = model.types.get(name),
        group = entry.collection
      const uses = model.references.filter(r => r.name === name).length
      function cell(title, value, change, color = '') {
        const field = input(title, value)
        field.onchange = () => attempt(() => apply(change(field.value)))
        field.onkeydown = e => {
          leave(e, field, value)
          // At once: the next key may come before the timer, for a field that goes.
          if (late) draw()
        }
        return el('div', {}, el('label', {}, ...(color ? [swatch(color)] : []), field))
      }
      return el(
        'div',
        { role: 'group', ariaLabel: name },
        cell('Rename ' + name, name, v => rename(model, name, v)),
        ...modes.map(mode =>
          cell(
            name + ' ' + mode,
            model.values.find(v => v.name === name && v.mode === mode)?.value ?? entry.value,
            v => [setValue(model, name, v, mode)],
            type === 'color' ? resolve(model, name, new Map([[group, mode]])) : '',
          ),
        ),
        select(
          'Alias ' + name,
          [
            { value: '', text: 'No alias' },
            ...[...model.types]
              .filter(([n, t]) => n !== name && t === type)
              .map(([value]) => ({ value })),
          ],
          alias(entry.value) ?? '',
          v =>
            attempt(() =>
              apply([setValue(model, name, v ? 'var(' + v + ')' : resolve(model, name))]),
            ),
        ),
        el('span', { className: 'muted' }, uses + (uses === 1 ? ' use' : ' uses')),
        press(
          'Duplicate ' + name,
          () => {
            const copy = unused(new Set(model.defaults.keys()), name, '')
            // A single stylesheet preserves all mode overrides in one undo step.
            const rules = model.values
              .filter(v => v.name === name)
              .map(
                v =>
                  (v.mode === 'default'
                    ? ':root'
                    : '[' + modeAttribute(group) + '="' + v.mode + '"]') +
                  '{' +
                  copy +
                  ':' +
                  v.value +
                  '}',
              )
            apply([insertAt(0, '<style>' + rules.join('') + '</style>')])
          },
          'Copy',
        ),
        press('Delete ' + name, () => apply(remove(model, name, w.view.html)), 'Trash'),
      )
    }
    const launch = press(
      'Variables',
      () => {
        draw()
        dialog.showModal()
      },
      'Variables',
    )
    shell.querySelector('.rail hr').before(launch)

    function inspect() {
      const paths = session.selection(),
        item = paths.length === 1 && lookup(w, paths[0])
      if (!item || !('tagName' in item.node)) return
      const model = tokens(w.view)
      if (!model.defaults.size) return
      // The layers of an instance are edited in their main.
      const instance = !!item.instancePath
      if (instance && (item.path.join() !== item.instancePath.join() || !model.modes.size)) return
      const source = sourceOf(item),
        text = item.node.tagName === 'span'
      const list = properties
        .map(([label, key]) => {
          if (text && label === 'Fill') key = 'color'
          return {
            label,
            key,
            names: [...model.types].filter(([, t]) => t === bindingType(key)).map(([n]) => n),
          }
        })
        .filter(p => !instance && p.names.length)
      const add = select('Apply variable', [], '', choice => {
        const [label, name] = choice.split('|')
        attempt(() => apply([bind(item, list.find(p => p.label === label).key, name)]))
      })
      add.append(
        ...list.map(({ label, names }) =>
          el('optgroup', { label }, ...names.map(n => new Option(n, label + '|' + n))),
        ),
      )
      add.className = 'plus'
      // It names nothing: what is bound shows below.
      add.selectedIndex = -1
      const root = el(
        'section',
        { className: 'variable-bindings' },
        heading('Variables', ...(instance ? [] : [add])),
      )
      for (const [group, modes] of model.modes)
        root.append(
          row(
            el('small', {}, group),
            select(
              'Mode ' + group,
              [{ value: '', text: 'Inherit' }, ...[...modes].map(value => ({ value }))],
              localMode(source, group),
              v => attempt(() => apply([attribute(source, modeAttribute(group), v || null)])),
            ),
          ),
        )
      for (const { label, key, names } of list) {
        const name = bound(item, key)
        if (!name) continue
        const value = resolve(model, name, resolved(item)?.scope)
        root.append(
          row(
            el('small', {}, label),
            select(
              'Bind ' + label,
              names.map(value => ({ value })),
              name,
              v => attempt(() => apply([bind(item, key, v)])),
            ),
            press('Unbind ' + label, () => apply(unbind(item, key, model)), 'Minus'),
          ),
          el(
            'div',
            { className: 'resolved' },
            el(
              'output',
              { ariaLabel: label + ' resolved value', title: value },
              ...(bindingType(key) === 'color' ? [swatch(value)] : []),
              value,
            ),
            ...(key.startsWith('bind-')
              ? [
                  press(
                    'Restore ' + label + ' fallback',
                    () => apply(unbind(item, key, model, true)),
                    'Undo',
                  ),
                ]
              : []),
            press('Go to ' + name, () => jump(model.defaults.get(name).start), 'Code'),
          ),
        )
      }
      inspector.append(root)
    }
    function jump(offset) {
      shell.querySelector('[data-action=source]').click()
      const source = shell.querySelector('textarea'),
        caret = session.read().slice(0, offset).replace(/\r\n?/g, '\n').length
      source?.focus()
      source?.setSelectionRange(caret, caret)
    }
    shell.addEventListener('inspect', inspect)
    // A field commits as the focus leaves it: draw once the focus has arrived.
    const stop = session.onChange(() => {
      if (dialog.open) late = window.setTimeout(draw)
    })
    return () => {
      stop()
      shell.removeEventListener('inspect', inspect)
      launch.remove()
      dialog.remove()
      status.remove()
      inspector.querySelector('.variable-bindings')?.remove()
    }
  }

  /* ── workspace/colour ── */

  const byte = n => Math.round(n).toString(16).padStart(2, '0')
  const part = n => Math.max(0, Math.min(1, n))

  // Figma's colour picker for a native colour field. It speaks to the field as
  // the browser's own does: `input` while a colour is tried, `change` when it is
  // chosen. The opacity travels along as data-alpha. Returns what makes a field:
  // swatch, hex and opacity of one #rrggbb or #rrggbbaa.
  function picker(w) {
    let h = 0,
      s = 0,
      v = 0,
      a = 1,
      name = ''
    const area = el(
      'div',
      { className: 'area', tabIndex: 0, ariaLabel: 'Saturation and brightness' },
      el('i'),
    )
    area.setAttribute('role', 'application')
    const slider = (ariaLabel, max) => el('input', { type: 'range', max: String(max), ariaLabel })
    const hue = slider('Hue', 359),
      alpha = slider('Colour opacity', 100)
    const title = titled('', 'Close picker', () => box.hidePopover())
    const box = el('div', { className: 'picker', popover: 'auto' }, title, area, hue, alpha)
    w.regions.dialogs.append(box)
    // The panel is drawn again after every change, so the field is found by its name.
    const field = () => w.shell.querySelector('input[type=color][aria-label="' + name + '"]')
    const rgb = () =>
      '#' +
      [5, 3, 1]
        .map(n => {
          const k = (n + h / 60) % 6
          return byte(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))))
        })
        .join('')
    function draw() {
      for (const [key, value] of Object.entries({
        h,
        x: s * 100 + '%',
        y: (1 - v) * 100 + '%',
        rgb: rgb(),
      }))
        box.style.setProperty('--' + key, String(value))
      hue.value = String(h)
      alpha.value = String(Math.round(a * 100))
    }
    let trying = false
    function tell(type) {
      draw()
      const input = field()
      if (!input || !box.matches(':popover-open')) return
      trying = type === 'input'
      input.value = rgb()
      input.dataset.alpha = String(a)
      input.dispatchEvent(new Event(type))
    }
    const at = e => {
      const r = area.getBoundingClientRect()
      s = part((e.clientX - r.x) / r.width)
      v = 1 - part((e.clientY - r.y) / r.height)
    }
    area.onpointerdown = e => {
      area.setPointerCapture(e.pointerId)
      at(e)
      tell('input')
    }
    area.onpointermove = e => {
      if (area.hasPointerCapture(e.pointerId)) {
        at(e)
        tell('input')
      }
    }
    area.onpointerup = () => {
      if (trying) tell('change')
    }
    // Escape in the middle of a drag takes the colour back.
    box.ontoggle = () => {
      if (trying) field()?.dispatchEvent(new Event('cancel'))
      trying = false
    }
    area.onkeydown = e => {
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[
        e.key
      ]
      if (!step) return
      e.preventDefault()
      s = part(s + step[0] / 100)
      v = part(v + step[1] / 100)
      tell('change')
    }
    for (const range of [hue, alpha])
      range.oninput = range.onchange = e => {
        h = Number(hue.value)
        a = Number(alpha.value) / 100
        tell(e.type)
      }
    function pick(input, opacity) {
      title.firstElementChild.textContent = name = input.ariaLabel
      a = opacity
      const [r, g, b] = [1, 3, 5].map(i => parseInt(input.value.slice(i, i + 2), 16) / 255),
        high = Math.max(r, g, b),
        d = high - Math.min(r, g, b)
      v = high
      s = high ? d / high : 0
      // Grey has no hue: the last one stays.
      if (d)
        h =
          Math.round(
            60 * (high === r ? (g - b) / d + 6 : high === g ? (b - r) / d + 2 : (r - g) / d + 4),
          ) % 360
      draw()
      // Inside the settings the browser takes it for a part of them.
      input.closest('.settings,.artboard').append(box)
      box.showPopover()
      uiPlace(
        box,
        input.closest('.settings,.inspector').getBoundingClientRect().left,
        input.getBoundingClientRect().top - 40,
      )
    }
    return ({ rows: [first], number, change }, name, read, plan) => {
      const solid = r => read(r).slice(0, 7),
        opacity = r => parseInt(read(r).slice(7) || 'ff', 16) / 255
      const mix = (rgb, alpha) => (alpha < 1 ? rgb + byte(alpha * 255) : rgb),
        code = rgb => rgb.slice(1).toUpperCase()
      const rgb = solid(first),
        alpha = opacity(first),
        swatch = el('input', { type: 'color', ariaLabel: name, value: rgb })
      // The picker holds the opacity too, while it is open.
      const now = r => plan(r, mix(swatch.value, Number(swatch.dataset.alpha ?? opacity(r))))
      swatch.oninput = swatch.onchange = e => {
        // The plan reads the layers as they were.
        w.live.undo()
        change(now, 0, e.type === 'input')
        show(swatch.value, Number(swatch.dataset.alpha ?? alpha))
      }
      swatch.oncancel = () => {
        w.live.undo()
        show(rgb, alpha)
      }
      swatch.onclick = e => {
        e.preventDefault()
        pick(swatch, alpha)
      }
      const hex = el('input', {
        value: code(rgb),
        ariaLabel: name + ' hex',
        spellcheck: false,
        maxLength: 7,
      })
      hex.onchange = () => {
        const value = hex.value
          .toLowerCase()
          .replace('#', '')
          .replace(/^(.)(.)(.)$/, '$1$1$2$2$3$3')
        if (/^[\da-f]{6}$/.test(value)) change(r => plan(r, mix('#' + value, opacity(r))))
        else hex.value = code(rgb)
      }
      hex.onkeydown = e => leave(e, hex, code(rgb))
      const percent = number(
        name + ' alpha',
        r => opacity(r) * 100,
        (r, n) => plan(r, mix(solid(r), n / 100)),
        { max: 100, unit: '%', glyph: '', digits: 0 },
      )
      function show(rgb, alpha) {
        swatch.value = rgb
        hex.value = code(rgb)
        percent.querySelector('input').value = String(Math.round(alpha * 100))
      }
      return el('div', { className: 'wide paint' }, el('label', {}, swatch, hex), percent)
    }
  }

  /* ── workspace/settings ── */

  // The settings of one row of the panel, in a popover beside it. The colour
  // picker opens inside, so that the browser keeps both open.
  function settings(w) {
    const { inspector, dialogs } = w.regions
    // One title with one Close: a field that is left by a press on it draws the rest anew.
    const title = titled('', 'Close settings', () => close()),
      body = el('div', {}, title)
    const box = el('div', { className: 'settings', popover: 'auto' }, body)
    dialogs.append(box)
    let top = 0
    const release = () =>
      inspector.querySelectorAll('.item>[aria-expanded=true]').forEach(b => {
        b.ariaExpanded = 'false'
      })
    const clear = () => {
      while (title.nextSibling) title.nextSibling.remove()
    }
    const close = () => box.hidePopover()
    // Escape in the drag of a number closes this first. The drag of a row goes on.
    box.onbeforetoggle = e => {
      if (e.newState === 'open') return
      panel.key = ''
      if (box.matches(':active')) w.drag.cancel()
      release()
    }
    // What no section draws again is gone, or belongs to another layer.
    w.shell.addEventListener('inspect', () => {
      clear()
      queueMicrotask(() => {
        if (!title.nextSibling) close()
      })
    })
    // A press that leaves a field draws anew what it is on. Its release goes to
    // the control of that name that stands in its place now.
    let held,
      was = ''
    const control = e => e.target.closest('.properties :is(button,select,input)')
    const named = c => c.getBoundingClientRect().y + (c.title || c.ariaLabel)
    w.shell.addEventListener(
      'mousedown',
      e => {
        held = control(e)
        was = held ? named(held) : ''
      },
      true,
    )
    w.shell.addEventListener('mouseup', e => {
      const now = control(e)
      if (!now || held?.isConnected !== false || named(now) !== was) return
      enter(now)
      // WebKit has no way to open a menu: it takes a second press there.
      if (now instanceof HTMLSelectElement) now.showPicker?.()
      else now.click()
    })
    const panel = {
      // Names what is edited: the list, its layers and length, and the row. '' when closed.
      key: '',
      // Called on each redraw of the panel, with the button that opens them and what
      // is in them: a title and the rows. Only what is open is drawn. Returns what
      // opens them, with their first field in use.
      bind(name, anchor, parts) {
        function draw() {
          const [content, ...rows] = parts()
          // A part of the panel, for its look and its Tab order.
          body.className = 'properties'
          title.firstElementChild.replaceChildren(content)
          clear()
          body.append(...rows)
          uiPlace(box, inspector.getBoundingClientRect().left, top)
        }
        const own = name === panel.key
        anchor.ariaExpanded = String(own)
        if (own) draw()
        return () => {
          release()
          anchor.ariaExpanded = 'true'
          if (!panel.key) box.showPopover()
          panel.key = name
          top = anchor.getBoundingClientRect().top - 40
          draw()
          enter(body.querySelector('input'))
        }
      },
      close,
    }
    return panel
  }
  // Row `i` of a list: what opens its settings, the eye, minus.
  function item(what, list, i, write, ...open) {
    const { hidden } = list[i],
      eye = hidden ? 'Show' : 'Hide'
    return el(
      'div',
      { className: 'row item' + (hidden ? ' muted' : '') },
      ...open,
      button(
        eye + ' ' + what,
        () => write(list.with(i, { ...list[i], hidden: hidden ? undefined : true })),
        eye,
      ),
      button('Remove ' + what, () => write(list.toSpliced(i, 1)), 'Minus'),
    )
  }
  const line = (name, ...controls) =>
    el('div', { className: 'row line' }, el('span', {}, name), ...controls)

  /* ── workspace/effects ── */

  const names = {
    inner: 'Inner shadow',
    drop: 'Drop shadow',
    blur: 'Layer blur',
    backdrop: 'Background blur',
  }
  const kinds = Object.keys(names),
    blurs = kind => kind[0] === 'b'
  const fresh = kind => ({ kind, x: 0, y: 4, blur: 4, spread: 0, color: '#00000040' })

  function effects({ w, rows, settings, section, number, change, colour }) {
    const { inspector, dialogs } = w.regions
    const host = r => hostOf(w.view, r.item.path),
      read = r => readEffects(r.item, host(r))
    const lists = rows.map(read),
      mixed = lists.some(l => JSON.stringify(l) !== JSON.stringify(lists[0])),
      list = mixed ? [] : lists[0]
    const box = rows.every(r => host(r).on === 'box'),
      bare = !box && 'An inner shadow needs a fill'
    const options = others =>
      kinds.map(value => ({
        value,
        text: names[value],
        disabled:
          value === 'inner'
            ? bare
            : blurs(value) &&
              others.some(e => e.kind === value) &&
              'A layer has one ' + names[value].toLowerCase(),
      }))

    // Effects leave no trace, and the last one takes a style along that holds nothing else.
    const css = (r, list) => ({ ...writeEffects(list, host(r)), style: list.length ? '' : null })
    const write = list => change(r => css(r, list))

    // Plus writes a shadow at once. Escape takes it back while the list of types
    // is open, and a chosen type is written in its place. The panel is drawn again in a
    // microtask, so what needs the new one waits for it.
    function add() {
      const put = kind => {
        const effect = fresh(kind),
          next = sorted([effect, ...list])
        write(next)
        return next.indexOf(effect)
      }
      const menu = el(
        'div',
        { className: 'menu zoom-menu types', popover: 'auto' },
        ...options(list).map(({ value, text, disabled }) =>
          // The first that can be chosen has the keyboard.
          el(
            'button',
            {
              title: disabled || text,
              disabled: !!disabled,
              autofocus: true,
              onclick() {
                menu.hidePopover()
                w.session.undo()
                const i = put(value)
                queueMicrotask(() => inspector.querySelectorAll('.effect')[i].click())
              },
            },
            el('span', {}, icon(text), text),
          ),
        ),
      )
      // A press on a type that is off takes the focus out of the list: its keys
      // are heard wherever it is.
      const keys = e =>
        roam(
          menu,
          e,
          () => {
            w.session.undo()
            queueMicrotask(() => plus().focus())
          },
          e.shiftKey ? -1 : 1,
        )
      addEventListener('keydown', keys, true)
      menu.ontoggle = () => {
        if (menu.matches(':popover-open')) return
        removeEventListener('keydown', keys, true)
        menu.remove()
      }
      const plus = () => inspector.querySelector('[title="Add effect"]')
      put(box ? 'inner' : 'drop')
      queueMicrotask(() => {
        dialogs.append(menu)
        menu.showPopover({ source: plus() })
      })
    }

    const id = 'effect ' + [w.session.selection(), list.length, ''],
      shadows = []
    section(
      'Effects',
      [button('Add effect', add, 'Plus')],
      mixed && el('div', { className: 'muted' }, 'Click + to replace mixed content'),
      ...list.map((effect, i) => {
        const { kind, hidden } = effect,
          name = names[kind]
        // One part changed: each layer's own angle and border count.
        const edit = (r, part) => css(r, list.with(i, { ...effect, ...part }))
        const field = (name, k, glyph, min = -1e5, max) =>
          number(
            name,
            () => effect[k],
            (r, n) => edit(r, { [k]: n }),
            { glyph, min, max },
          )
        const others = list.toSpliced(i, 1)
        function parts() {
          const shadow = !blurs(kind)
          return [
            select('Effect type', options(others), kind, value => {
              // Shadows keep their values among each other, and so do blurs.
              const to = value,
                next = { ...(blurs(to) === blurs(kind) ? effect : fresh(to)), kind: to, hidden },
                all = sorted(list.with(i, next))
              settings.key = id + all.indexOf(next)
              write(all)
            }),
            ...(shadow
              ? [
                  line('Position', field('Position X', 'x', 'X')),
                  line('', field('Position Y', 'y', 'Y')),
                ]
              : []),
            line('Blur', field('Blur', 'blur', 'Layer blur', 0, 250)),
            ...(shadow && box ? [line('Spread', field('Spread', 'spread', 'Spread'))] : []),
            ...(shadow
              ? [
                  line(
                    'Color',
                    colour(
                      'Color',
                      () => effect.color,
                      (r, color) => edit(r, { color }),
                    ),
                  ),
                ]
              : []),
          ]
        }
        let dragged = false
        // A drag may end in a click. One from the keyboard has no detail.
        const open = button(name, e => {
          if (dragged && e?.detail) return
          show()
        })
        open.className = 'effect'
        open.prepend(icon(name))
        const show = settings.bind(id + i, open, parts)
        const clear = () => shadows.forEach(row => delete row.dataset.drop)
        // A shadow is dragged to its place among the shadows.
        open.onpointerdown = e => {
          dragged = false
          if (e.button || !shadows[i] || open.matches(':disabled')) return
          let to = i
          w.drag.begin(open, e, e.clientX, e.clientY, {
            start() {
              dragged = true
              settings.close()
            },
            move(_, _x, y) {
              // The rows whose middle is above the pointer stay above this one.
              to = shadows.filter(
                (other, n) => n !== i && other.getBoundingClientRect().top + 16 < y,
              ).length
              clear()
              shadows[to].dataset.drop = to > i ? 'after' : 'before'
              // Its own place has no line.
              entry.dataset.drop = ''
            },
            end: clear,
            commit() {
              if (to !== i) write(others.toSpliced(to, 0, effect))
            },
          })
        }
        const entry = item('effect', list, i, write, open)
        if (bare && hidden && kind === 'inner')
          Object.assign(entry.children[1], { disabled: true, title: bare })
        if (!blurs(kind)) shadows.push(entry)
        return entry
      }),
    )
  }

  /* ── workspace/guides ── */

  // The help lines over one board or frame. A guide of the panel is one entry
  // of the frame's record, and its ruler guides stay as they are.
  function layoutGuides({
    w,
    rows: [{ item: frame }, more],
    settings,
    section,
    number,
    change,
    colour,
  }) {
    if (more || !accepts(w, frame.path)) return
    const guides = readGuides(frame.children),
      { layout } = guides
    const css = layout => ({ [guideNote]: guideOp(frame.path, { ...guides, layout }).value })
    const write = layout => change(() => css(layout))
    // The panel is drawn again in a microtask.
    function add() {
      w.guides = true
      write([
        ...layout,
        {
          pattern: 'grid',
          color: '#ff00001a',
          size: 10,
          count: 5,
          align: 'stretch',
          offset: 0,
          gutter: 20,
        },
      ])
      queueMicrotask(() =>
        w.regions.inspector
          .querySelectorAll('[title="Layout guide settings"]')
          [layout.length].click(),
      )
    }
    section(
      'Layout guide',
      [button('Add layout guide', add, 'Plus')],
      ...layout.map((guide, i) => {
        const { pattern, size, count, align } = guide,
          grid = pattern === 'grid',
          across = pattern === 'rows',
          stretch = align === 'stretch'
        const edit = part => css(layout.with(i, { ...guide, ...part }))
        // A handle has no glyph, a field that is off no handle. Without a number a field says Auto.
        function field(name, k, min, off = false, menu) {
          const label = number(
            name,
            () => (off && k === 'size' ? NaN : Number(guide[k])),
            (_, n) => edit({ [k]: k === 'count' ? Math.round(n) : n }),
            { min, menu, glyph: off ? '' : '\xa0', empty: 'Auto' },
          )
          label.querySelector('input').disabled = off
          return line(name, label)
        }
        const name = grid
          ? `Grid ${size}px`
          : `${count === 'auto' ? 'Auto' : count} ${count === 1 ? pattern.slice(0, -1) : pattern}${stretch ? '' : ` (${size}px)`}`
        const open = button(
          'Layout guide settings',
          () => show(),
          grid ? 'Grid' : 'Columns',
          +across,
        )
        const show = settings.bind('guide ' + [frame.path, layout.length, i], open, () => {
          const paint = line(
            'Color',
            colour(
              'Color',
              () => guide.color,
              (_, color) => edit({ color }),
            ),
          )
          return [
            select(
              'Guide type',
              [
                { value: 'grid', text: 'Grid' },
                { value: 'columns', text: 'Columns' },
                { value: 'rows', text: 'Rows' },
              ],
              pattern,
              value => change(() => edit({ pattern: value })),
            ),
            ...(grid
              ? [field('Size', 'size', 1), paint]
              : [
                  field(
                    'Count',
                    'count',
                    1,
                    false,
                    select(
                      'Count type',
                      [
                        { value: 'Fixed' },
                        { value: 'Auto', disabled: stretch && 'Stretch needs a count' },
                      ],
                      count === 'auto' ? 'Auto' : 'Fixed',
                      value => change(() => edit({ count: value === 'Auto' ? 'auto' : 5 })),
                    ),
                  ),
                  paint,
                  // Stretch finds the width from the count, so it needs one.
                  line(
                    'Type',
                    select(
                      'Type',
                      [
                        { value: 'min', text: across ? 'Top' : 'Left' },
                        { value: 'max', text: across ? 'Bottom' : 'Right' },
                        { value: 'center', text: 'Center' },
                        { value: 'stretch', text: 'Stretch' },
                      ],
                      align,
                      value =>
                        change(() =>
                          edit({
                            align: value,
                            count: value === 'stretch' && count === 'auto' ? 5 : count,
                          }),
                        ),
                    ),
                  ),
                  field(across ? 'Height' : 'Width', 'size', 1, stretch),
                  field(stretch ? 'Margin' : 'Offset', 'offset', -1e5, align === 'center'),
                  field('Gutter', 'gutter', 0),
                ]),
          ]
        })
        return item(
          'layout guide',
          layout,
          i,
          write,
          open,
          button(name, () => show()),
        )
      }),
    )
  }

  /* ── workspace/fields ── */

  // What a section gets to draw itself and to change the layers.

  function fields(w) {
    const { inspector, dialogs } = w.regions
    const colour = picker(w),
      popover = settings(w)
    // The four sides and the four corners open under their one field.
    const open = { sides: false, corners: false }
    // A held arrow key is one undo step: its repeats carry the press's name.
    let steps = 0
    // The geometry fields of the panel as it stands: each shows the layers as
    // they are now, or goes back to what it showed when the panel was drawn.
    let live = [],
      moved = false
    // Its controls, then the settings'.
    const stops = () => [
      ...w.shell.querySelectorAll(
        ':is(.inspector,:popover-open)>.properties :enabled:is(input,select,button)',
      ),
    ]
    // A change draws the panel again, in a microtask. The keyboard stays at the
    // control of the same number, here and in the panel of a ruler guide.
    const again = at => queueMicrotask(() => enter(stops()[at]))
    function tab(e) {
      if (e.key !== 'Tab' || e.isComposing) return
      const all = stops(),
        from = all.indexOf(e.target),
        to = from + (e.shiftKey ? -1 : 1),
        root = inspector.querySelector('.properties')
      if (from < 0 || !all[to]) return
      e.preventDefault()
      // Leaving a field writes it, and that takes this panel away.
      enter(all[to])
      if (!root?.isConnected) again(to)
    }
    // A drag in the panel shows at once; the repaint it asks for draws the outlines.
    for (const part of [inspector, dialogs])
      part.onpointermove =
        part.onpointerup =
        part.onpointercancel =
          e => {
            w.drag.feed(e, e.clientX, e.clientY)
            w.drag.flush()
          }
    function render() {
      live = []
      const paths = w.session.selection()
      if (
        !paths.length ||
        !inspector.querySelector('h3 input') ||
        paths.some(p => !lookup(w, p) || lookup(w, p).instancePath)
      )
        return
      const read = path => {
        const item = lookup(w, path),
          node = w.element(path)
        const rect = node.getBoundingClientRect(),
          parent = node.parentElement,
          origin = parent.getBoundingClientRect()
        const win = node.ownerDocument.defaultView
        const css = win.getComputedStyle(node),
          pc = win.getComputedStyle(parent)
        // A layer at an angle, its own or its parent's, is not its bounding box:
        // its size is its own, fractions kept, and its place in its parent is
        // where it stands with every turn taken off, as the layout put it.
        const tilt = askew(node),
          size = tilt ? extent(node) : rect
        const [at, base] = tilt
          ? level(node, () => [node.getBoundingClientRect(), parent.getBoundingClientRect()])
          : [rect, origin]
        return {
          item,
          el: node,
          size,
          css,
          pc,
          column: pc.flexDirection.startsWith('column'),
          x: at.x - base.x + parent.scrollLeft,
          y: at.y - base.y + parent.scrollTop,
        }
      }
      const rows = paths.map(read)
      const root = el('fieldset', {
        className: 'properties',
        disabled: paths.some(p => locked(w, p)),
      })
      const first = rows[0]
      const stay = run => {
        const at = stops().findIndex(e => e.matches(':focus-visible'))
        run()
        // Nothing changed, so nothing is drawn again.
        if (!root.isConnected) again(at)
      }
      function change(plan, n = 0, preview = false, merge) {
        if (root.disabled) return
        const next = new Map(),
          ops = writes(new Map(rows.map(r => [r.item, plan(r, n, next)])))
        if (preview) w.live.play(ops)
        else stay(() => commit(w, ops, { records: next, merge }))
      }
      const every = test => rows.every(test)
      const unfold = () =>
        stay(() => {
          root.remove()
          render()
        })
      function section(title, actions, ...content) {
        const kept = list => list.filter(n => !!n)
        root.append(el('section', {}, heading(title, ...kept(actions)), ...kept(content)))
      }
      function toggle(name, glyph, on, run, turn = 0) {
        const b = button(name, run, glyph, turn)
        b.setAttribute('aria-pressed', String(on))
        return b
      }
      const set = (cls, ...children) => el('div', { className: 'set ' + cls }, ...children)
      let scrubbed
      // The field of one number. Its letter or glyph is a handle to drag.
      function number(
        name,
        get,
        plan,
        {
          min = 0,
          max = 100000,
          mixed = false,
          follows = false,
          unit = '',
          glyph = name,
          turn = 0,
          menu,
          auto = false,
          empty = 'Mixed',
          digits = 3,
        } = {},
      ) {
        const bound = n => round(Math.max(min, Math.min(max, n)))
        const input = el('input', {
          type: 'number',
          step: 'any',
          min: String(min),
          max: String(max),
          ariaLabel: name,
        })
        const handle = el('span', {}, glyph in icons ? icon(glyph, turn) : glyph)
        handle.title = 'Drag to adjust ' + name
        const shown = rows => rows.map(r => Number(get(r).toFixed(digits)))
        const text = values =>
          !mixed && values.every(v => v === values[0]) ? String(values[0]) : ''
        const values = shown(rows),
          initial = text(values)
        // A field in use is the user's: a scrub writes its own, typing is not overwritten.
        if (follows)
          live.push(now => {
            if (input !== scrubbed && input !== document.activeElement)
              input.value = now ? text(shown(paths.map(read))) : initial
          })
        input.placeholder = empty
        input.defaultValue = initial
        input.onkeydown = e => {
          leave(e, input, initial)
          const way = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0
          if (!way || e.isComposing) return
          e.preventDefault()
          const from = input.valueAsNumber || 0,
            n = bound(from + way * (e.shiftKey ? 10 : 1))
          if (n !== from) change(plan, n, false, 'step' + (e.repeat ? steps : ++steps))
        }
        // Three decimals count, up to the most there is. If nothing comes of it
        // the field shows what it did.
        input.onchange = () => {
          const n = round(Math.min(max, input.valueAsNumber))
          input.value = initial
          if (String(n) !== initial && n >= min) change(plan, n)
        }
        // A scrub is a drag: the layers follow live and the release is one undo
        // step. Escape, a lost capture and a blur end it in the drag controller.
        handle.onpointerdown = e => {
          e.preventDefault()
          const typed = document.activeElement
          let n = values[0]
          if (typed.value !== typed.defaultValue) {
            // Written first, it draws the handle anew.
            typed.blur()
            return queueMicrotask(() =>
              document.elementFromPoint(e.x, e.y).dispatchEvent(new PointerEvent(e.type, e)),
            )
          }
          scrubbed = input
          w.drag.begin(handle, e, e.clientX, e.clientY, {
            move(_, x) {
              n = bound((values[0] || 0) + x - e.clientX)
              // The plans read the layers as they were.
              w.live.undo()
              input.value = String(n)
              change(plan, n, true)
            },
            end() {
              scrubbed = undefined
              w.live.undo()
              input.value = initial
              w.invalidate()
            },
            commit() {
              if (n !== values[0]) change(plan, n)
            },
          })
        }
        const label = el('label', {}, ...(glyph ? [handle] : []), input)
        if (unit) label.dataset.unit = unit
        if (menu) label.append(menu)
        // Hug, Fill and Auto set the number: the field says so.
        label.classList.toggle('auto', auto)
        return label
      }
      // The field of a length that is written to one or more properties.
      function length(name, keys, look = {}) {
        const get = (r, key = keys[0]) => r.css.getPropertyValue(key)
        return number(
          name,
          r => parseFloat(get(r)),
          (_, n) => Object.fromEntries(keys.map(key => [key, n + 'px'])),
          { mixed: rows.some(r => keys.some(key => get(r, key) !== get(r))), ...look },
        )
      }
      const place = ['x', 'y'].map(a =>
        number(
          a.toUpperCase(),
          r => r[a],
          (r, n) => {
            const horizontal = a === 'x',
              start = horizontal ? 'left' : 'top',
              end = horizontal ? 'right' : 'bottom'
            const delta = n - r[a],
              staticFlow = r.css.position === 'static'
            const trailing =
              !staticFlow &&
              r.el.style[end] &&
              r.el.style[end] !== 'auto' &&
              (!r.el.style[start] ||
                r.el.style[start] === 'auto' ||
                (horizontal && r.pc.direction === 'rtl'))
            const prop = trailing ? end : start
            const base = staticFlow ? 0 : parseFloat(r.css[prop]) || 0
            const offsets = { [prop]: base + (trailing ? -delta : delta) + 'px' }
            if (staticFlow) {
              offsets.position = 'relative'
              // Static elements can have dormant offsets from a prior layout.
              for (const side of ['left', 'right', 'top', 'bottom'])
                if (side !== prop && authored(r.item, side)) offsets[side] = 'auto'
            }
            return offsets
          },
          { min: -1e5, follows: true },
        ),
      )
      // A layer in a flex parent can leave the flow. A board does not turn, and
      // neither does an inline box. No rotation is no declaration.
      const flowing = every(r => r.pc.display.includes('flex'))
      section(
        'Position',
        [
          flowing &&
            toggle('Absolute', 'Absolute', first.css.position === 'absolute', () =>
              change(r => ({ position: r.css.position === 'absolute' ? 'static' : 'absolute' })),
            ),
        ],
        arrange(w),
        row(...place),
        paths.every(p => p.length > 1) &&
          every(r => r.css.display !== 'inline') &&
          row(
            number(
              'Rotation',
              r => parseFloat(r.css.rotate) || 0,
              (_, n) => ({ rotate: n ? n + 'deg' : null }),
              { min: -360, max: 360, follows: true, unit: '°' },
            ),
          ),
      )
      function fixedSize(r, a, n) {
        if (r.css.boxSizing !== 'content-box') return n
        const sides = a === 'width' ? ['left', 'right'] : ['top', 'bottom']
        for (const side of sides) {
          n -= parseFloat(r.css.getPropertyValue('padding-' + side))
          n -= parseFloat(r.css.getPropertyValue('border-' + side + '-width'))
        }
        return Math.max(0, n)
      }
      function definite(path, axis) {
        if (!path.length) return false
        const item = lookup(w, path)
        if (!item) return false
        if (authored(item, axis)?.endsWith('px')) return true
        // Follow a Fill allocation to its fixed ancestor, stopping at Hug.
        return !!owner(item)?.fill.includes(axis) && definite(path.slice(0, -1), axis)
      }
      // Fixed, Hug and Fill live in the field they are about.
      const size = axes.map(a => {
        const name = a === 'width' ? 'Width' : 'Height'
        const indefinite = rows.some(
          r =>
            !r.pc.display.includes('flex') ||
            r.css.position === 'absolute' ||
            !definite(r.item.path.slice(0, -1), a),
        )
        const mode = r =>
          owner(r.item)?.fill.includes(a)
            ? 'Fill'
            : r.el.style[a] === 'fit-content'
              ? 'Hug'
              : 'Fixed'
        return number(
          name[0],
          r => r.size[a],
          (r, n, next) => sizing(r.item, next, r.column, a, 'Fixed', fixedSize(r, a, n)),
          {
            follows: true,
            auto: every(r => mode(r) === mode(first) && mode(r) !== 'Fixed'),
            menu: Object.assign(
              select(
                name + ' sizing',
                [
                  { value: 'Fixed', more: ' ' + a },
                  { value: 'Hug', more: ' contents' },
                  {
                    value: 'Fill',
                    more: ' container',
                    disabled: indefinite && 'Fill needs a definite flex parent ' + a,
                  },
                ],
                every(r => mode(r) === mode(first)) ? mode(first) : '',
                value =>
                  change((r, _, next) =>
                    sizing(r.item, next, r.column, a, value, fixedSize(r, a, r.size[a])),
                  ),
              ),
              { className: 'quiet' },
            ),
          },
        )
      })
      const { item, css } = first,
        flex = rows.length === 1 && css.display.includes('flex')
      const layout = [row(...size)]
      if (flex) {
        const column = css.flexDirection.startsWith('column'),
          spread = css.justifyContent === 'space-between'
        const direct = name =>
          toggle(
            name,
            'Flow',
            column === (name === 'Column'),
            () => {
              const next = new Map()
              const plans = new Map([[item, { 'flex-direction': name.toLowerCase() }]])
              for (const child of item.children)
                if (owner(child)) plans.set(child, sizing(child, next, name === 'Column'))
              stay(() => apply(w, plans, next))
            },
            name === 'Column' ? 0 : 3,
          )
        layout.unshift(
          row(
            set('wide switch', direct('Column'), direct('Row')),
            toggle('Wrap', 'Wrap', css.flexWrap !== 'nowrap', () =>
              change(() => ({ 'flex-wrap': css.flexWrap === 'nowrap' ? 'wrap' : 'nowrap' })),
            ),
          ),
        )
        const gap = number(
          'Gap',
          r => parseFloat(column ? r.css.rowGap : r.css.columnGap) || 0,
          (_, n) => {
            const axis = column ? 'row-gap' : 'column-gap'
            const short = item.styles.find(d => d.property === 'gap')
            const long = item.styles.find(d => d.property === axis)
            if (long && (!short || long.start > short.start)) return { [axis]: n + 'px' }
            const values = short?.value.split(/\s+/)
            if (values?.length === 2) {
              values[column ? 0 : 1] = n + 'px'
              return { gap: values.join(' ') }
            }
            return { gap: n + 'px' }
          },
          {
            turn: +column,
            auto: spread,
            menu: select(
              'Spacing',
              [{ value: 'Packed' }, { value: 'Auto', more: ', space between' }],
              spread ? 'Auto' : 'Packed',
              value =>
                change(() => ({
                  'justify-content': value === 'Auto' ? 'space-between' : 'flex-start',
                })),
            ),
          },
        )
        const grid = el('div', { className: 'alignment' })
        const start = value =>
          ['normal', 'start', 'stretch'].includes(value) ? 'flex-start' : value
        const align = (i, reverse) => ['flex-start', 'center', 'flex-end'][reverse ? 2 - i : i]
        for (const [y, v] of ['Top', 'Middle', 'Bottom'].entries())
          for (const [x, h] of ['left', 'center', 'right'].entries()) {
            const rtl = css.direction === 'rtl'
            const main = align(
              column ? y : x,
              css.flexDirection.endsWith('reverse') !== (!column && rtl),
            )
            const cross = align(
              column ? x : y,
              (css.flexWrap === 'wrap-reverse') !== (column && rtl),
            )
            // The bars of the glyph lie across the flow.
            grid.append(
              toggle(
                v + ' ' + h,
                'Text ' + (column ? h : ['left', 'center', 'right'][y]),
                start(css.justifyContent) === main && start(css.alignItems) === cross,
                () => change(() => ({ 'justify-content': main, 'align-items': cross })),
                +!column,
              ),
            )
          }
        const more = toggle('Individual padding', 'Sides', open.sides, () => {
          open.sides = !open.sides
          unfold()
        })
        layout.push(el('div', { className: 'row tall' }, grid, gap))
        if (open.sides) {
          const [top, right, bottom, left] = ['Top', 'Right', 'Bottom', 'Left'].map((s, turn) =>
            length(s, ['padding-' + s.toLowerCase()], { glyph: 'Side', turn }),
          )
          layout.push(row(left, top, more), row(right, bottom))
        } else
          layout.push(
            row(
              length('Horizontal padding', ['padding-left', 'padding-right'], { glyph: 'Padding' }),
              length('Vertical padding', ['padding-top', 'padding-bottom'], {
                glyph: 'Padding',
                turn: 1,
              }),
              more,
            ),
          )
      }
      section(
        flex ? 'Auto layout' : 'Layout',
        [
          paths.length > 1
            ? button('Auto layout', () => wrap(w), 'AutoLayout')
            : !flex &&
              button('Add auto layout', () => change(() => ({ display: 'flex' })), 'AutoLayout'),
        ],
        ...layout,
      )

      const corners = ['top-left', 'top-right', 'bottom-left', 'bottom-right'].map(
        c => 'border-' + c + '-radius',
      )
      const [tl, tr, bl, br] = open.corners
        ? ['Top left', 'Top right', 'Bottom left', 'Bottom right'].map((name, i) =>
            length(name, [corners[i]], { glyph: 'Corner', turn: [0, 1, 3, 2][i] }),
          )
        : []
      section(
        'Appearance',
        [],
        row(
          number(
            'Opacity',
            r => Number(r.css.opacity) * 100,
            (_, n) => ({ opacity: String(n / 100) }),
            { max: 100, unit: '%', digits: 0 },
          ),
          length('Corner radius', corners),
          toggle('Individual corners', 'Corners', open.corners, () => {
            open.corners = !open.corners
            unfold()
          }),
        ),
        tl && row(tl, tr),
        tl && row(bl, br),
      )

      // A text layer is a span: its fill is the colour of the text.
      const text = every(r => 'tagName' in r.item.node && r.item.node.tagName === 'span')
      if (text && rows.length === 1) {
        const family = css.fontFamily.split(',')[0].replace(/["']/g, ''),
          fonts = [
            'system-ui',
            'Arial',
            'Helvetica',
            'Verdana',
            'Georgia',
            'Times New Roman',
            'Courier New',
            'monospace',
          ]
        const known = (value, list) =>
          list.some(o => o.value === value) ? list : [{ value }, ...list]
        const font = el('input', { value: family, ariaLabel: 'font family', spellcheck: false })
        const write = value => {
          if (!value.trim() || /[;'"<>]/.test(value)) return font.setCustomValidity('Invalid value')
          try {
            change(() => ({ 'font-family': value.trim() }))
          } catch {
            font.setCustomValidity('Invalid value')
            font.reportValidity()
          }
        }
        font.onchange = () => write(font.value)
        font.oninput = () => font.setCustomValidity('')
        font.onkeydown = e => leave(e, font, family)
        const across =
          css.textAlign === 'center'
            ? 'center'
            : ['right', 'end'].includes(css.textAlign)
              ? 'right'
              : 'left'
        section(
          'Typography',
          [],
          row(
            el(
              'label',
              { className: 'wide box' },
              font,
              select(
                'Fonts',
                known(
                  family,
                  fonts.map(value => ({ value, font: value })),
                ),
                family,
                write,
              ),
            ),
          ),
          row(
            select(
              'font weight',
              known(
                css.fontWeight,
                [
                  'Thin',
                  'Extra Light',
                  'Light',
                  'Regular',
                  'Medium',
                  'Semi Bold',
                  'Bold',
                  'Extra Bold',
                  'Black',
                ].map((text, i) => ({ value: String(i * 100 + 100), text })),
              ),
              css.fontWeight,
              value => change(() => ({ 'font-weight': value })),
            ),
            length('font size', ['font-size'], {
              glyph: '',
              menu: select(
                'Sizes',
                known(
                  String(parseFloat(css.fontSize)),
                  [10, 11, 12, 13, 14, 15, 16, 20, 24, 32, 36, 40, 48, 64, 96, 128].map(n => ({
                    value: String(n),
                  })),
                ),
                String(parseFloat(css.fontSize)),
                value => change(() => ({ 'font-size': value + 'px' })),
              ),
            }),
          ),
          row(
            length('line height', ['line-height'], { empty: 'Auto' }),
            length('letter spacing', ['letter-spacing'], { min: -1e3, empty: '0' }),
          ),
          row(
            set(
              'switch',
              ...['left', 'center', 'right'].map(side =>
                toggle('Text ' + side, 'Text ' + side, side === across, () =>
                  change(() => ({ 'text-align': side })),
                ),
              ),
            ),
          ),
        )
      }

      const line = { 'border-style': 'solid', 'border-width': '1px' }
      const panel = {
        w,
        rows,
        settings: popover,
        section,
        number,
        change,
        colour: (...field) => colour(panel, ...field),
      }
      function paint(name, property) {
        const stroke = property === 'border-color',
          key = stroke ? 'border-top-color' : property
        const read = r => {
          const parts = r.css
            .getPropertyValue(key)
            .match(/[\d.]+/g)
            .map(Number)
          if (parts[3] < 1) parts[3] *= 255
          else parts.length = 3
          return '#' + parts.map(byte).join('')
        }
        const write = (r, color) => ({
          [property]: color,
          ...(stroke && r.css.borderTopStyle === 'none' && line),
        })
        const image = property === 'background-color' && first.css.backgroundImage
        const shown = stroke
          ? rows.some(r => r.css.borderTopStyle !== 'none')
          : property === 'color' ||
            rows.some(r => !/^#.{6}00$/.test(read(r)) || authored(r.item, property))
        const pictured = !!image && image !== 'none'
        if (!shown && !pictured)
          return section(name, [
            button(
              'Add ' + name.toLowerCase(),
              () => change(r => (stroke ? line : write(r, '#d9d9d9'))),
              'Plus',
            ),
          ])
        const remove = (what, plan) => button('Remove ' + what, () => change(() => plan), 'Minus')
        const thumb = el('span', { className: 'swatch' })
        if (pictured) thumb.style.backgroundImage = String(image)
        section(
          name,
          [],
          pictured &&
            row(
              el('div', { className: 'wide box' }, thumb, 'Image'),
              remove('image', { 'background-image': null }),
            ),
          shown &&
            row(
              panel.colour(name, read, write),
              property === 'color'
                ? ''
                : remove(
                    name.toLowerCase(),
                    stroke ? { 'border-style': 'none' } : { [property]: null },
                  ),
            ),
          stroke &&
            row(
              number(
                'Stroke width',
                r => parseFloat(r.css.borderTopWidth),
                (_, n) => ({ 'border-width': n + 'px' }),
              ),
            ),
        )
      }
      paint('Fill', text ? 'color' : 'background-color')
      if (text && rows.some(r => authored(r.item, 'background-color')))
        paint('Background', 'background-color')
      paint('Stroke', 'border-color')
      effects(panel)
      layoutGuides(panel)
      // Filled first: every section reads styles, and a panel in the page would be laid out for each.
      inspector.append(root)
    }
    // The viewport says so after every frame it draws. During a drag the fields
    // follow the layers; a drag that ends without a change puts them back.
    const follow = () => {
      const now = w.drag.active
      if ((!now && !moved) || !inspector.querySelector('.properties')) return
      moved = now
      for (const show of live) show(now)
    }
    w.shell.addEventListener('geometry', follow)
    w.shell.addEventListener('inspect', render)
    w.shell.addEventListener('keydown', tab)
    return () => {
      w.shell.removeEventListener('keydown', tab)
      w.shell.removeEventListener('inspect', render)
      w.shell.removeEventListener('geometry', follow)
    }
  }

  /* ── workspace/shortcuts ── */

  function shortcuts(w) {
    const { shell } = w
    const [list, view] = shell.querySelectorAll('.menu')
    for (const [id, menu] of [
      ['menu', list],
      ['zoom', view],
    ]) {
      const trigger = shell.querySelector('[data-action=' + id + ']')
      trigger.popoverTargetElement = menu
      // WebKit leaves a clicked button without focus, and the keys go nowhere.
      trigger.onclick = () => trigger.focus()
      menu.ontoggle = () => {
        trigger.ariaExpanded = String(menu.matches(':popover-open'))
      }
      menu.onclick = e => {
        if (e.target.closest('button') && menu.matches(':popover-open')) menu.hidePopover()
      }
      trigger.onkeydown = menu.onkeydown = e =>
        roam(menu, e, () => trigger.focus(), Number(e.target === trigger && !e.shiftKey))
    }
    const mac = navigator.platform.startsWith('Mac')
    const commands = [
      {
        'Mod+z': 'Undo',
        'Mod+Shift+z': 'Redo',
        'Mod+x': 'Cut',
        'Mod+c': 'Copy',
        'Mod+v': 'Paste',
        'Mod+d': 'Duplicate',
        Delete: 'Delete',
      },
      { 'Shift+A': 'Auto layout' },
      { v: 'Select', h: 'Hand', f: 'Frame', r: 'Rectangle', t: 'Text' },
      {
        'Shift+1': 'Fit all',
        'Shift+2': 'Fit selection',
        'Shift+0': 'Zoom to 100%',
        '+': 'Zoom in',
        '-': 'Zoom out',
        'Shift+R': 'Rulers',
        'Shift+G': 'Layout guides',
      },
    ]
    for (const group of commands) {
      list.append(document.createElement('hr'))
      for (const [combo, name] of Object.entries(group)) {
        const key = combo.split('+').at(-1) || '+'
        const mod = combo.includes('Mod'),
          shift = combo.includes('Shift')
        const label = name + ' · ' + combo
        const display = key === 'Delete' ? (mac ? '⌫' : key) : key.toUpperCase().replace('-', '−')
        const prefix = mac
          ? (shift ? '⇧' : '') + (mod ? '⌘' : '')
          : (mod ? 'Ctrl+' : '') + (shift ? 'Shift+' : '')
        const keys = el('kbd', { ariaHidden: 'true' }, prefix + display)
        // The zoom menu shows the same keys beside its own items.
        ;[...view.children].find(b => b.textContent === name)?.append(keys.cloneNode(true))
        const b = el('button', { title: label, ariaLabel: label }, name, keys)
        b.onclick = () => {
          list.hidePopover()
          shell.querySelector('.canvas').focus()
          w.route({
            event: new KeyboardEvent('keydown', { key, ctrlKey: mod, shiftKey: shift }),
            x: 0,
            y: 0,
          })
        }
        list.addEventListener('beforetoggle', () => {
          b.disabled =
            editingBlocked(w) ||
            (!w.session.selection().length &&
              ['Cut', 'Copy', 'Duplicate', 'Delete'].includes(name)) ||
            (name === 'Auto layout' && !wrappable(w)) ||
            !!shell.querySelector(
              `[data-action="${name === 'Fit selection' ? 'focus' : name.toLowerCase()}"]:disabled`,
            )
        })
        list.append(b)
      }
    }
    let toast = 0
    return w.register(1, ({ event: e }) => {
      if (!('key' in e) || e.type !== 'keydown' || e.isComposing || e.altKey || editingBlocked(w))
        return false
      const k = e.key.toLowerCase(),
        zero = e.code === 'Digit0' || k === '0'
      const press = id => shell.querySelector('[data-action=' + id + ']').click()
      if (e.ctrlKey || e.metaKey) {
        if (k === 'z' || k === 'y') (e.shiftKey || k === 'y' ? w.session.redo : w.session.undo)()
        else if (zero) press('reset')
        else return false
      } else if (e.shiftKey && k === 'a') wrap(w)
      else if (e.shiftKey && (k === 'r' || k === 'g')) {
        const shown =
          k === 'r' ? (w.rulers = shell.classList.toggle('rulers')) : (w.guides = !w.guides)
        const status = shell.querySelector('output')
        const text = (status.textContent =
          (k === 'r' ? 'Rulers ' : 'Layout guides ') + (shown ? 'visible' : 'hidden'))
        clearTimeout(toast)
        toast = window.setTimeout(() => {
          if (status.textContent === text) status.textContent = ''
        }, 3000)
        w.invalidate()
      } else if (e.shiftKey && zero) press('reset')
      // Plus is Shift and equals on most keyboards; either key zooms in.
      else if (k === '+' || k === '=' || k === '-') press(k === '-' ? 'out' : 'in')
      else if (e.shiftKey && (['Digit1', 'Digit2'].includes(e.code) || ['1', '2'].includes(k)))
        w.fit(e.code === 'Digit2' || k === '2')
      else if (k === 'v' || k === 'h') press(k === 'v' ? 'Select' : 'Hand')
      else return false
      e.preventDefault()
      return true
    })
  }

  /* ── workspace/layout.mount ── */

  function layoutMount(shell) {
    const w = workspace(shell),
      dispose = fields(w),
      stop = shortcuts(w)
    return () => {
      dispose()
      stop()
    }
  }

  /* ── workspace/text ── */

  const editors = new WeakMap()
  // Starts editing a text layer in place. False when it cannot be edited.
  function edit(w, path) {
    return editors.get(w)?.(path) ?? false
  }

  function textEditing(w) {
    const { session } = w
    const host = w.shell.querySelector('.canvas')
    let active
    let cancel = () => {}
    function begin(path) {
      const item = lookup(w, path),
        el = w.element(path)
      if (
        editingBlocked(w) ||
        !item ||
        item.instancePath ||
        !el ||
        !('tagName' in item.node) ||
        item.node.tagName !== 'span' ||
        item.children.some(c => 'tagName' in c.node) ||
        el.closest('[inert]') ||
        !el.getClientRects().length
      )
        return false
      const before = session.read(),
        original = el.textContent ?? '',
        doc = el.ownerDocument
      const loc = item.node.sourceCodeLocation
      const nodes = Array.from(el.childNodes, n => n.cloneNode(true))
      const css = el.style.cssText
      const abort = new AbortController()
      const { signal } = abort
      let composing = 0
      function finish(save, focus = false) {
        if (signal.aborted) return
        abort.abort()
        active = undefined
        // Chromium leaves a caret placeholder after deleting all text.
        const content = Array.from(el.childNodes).filter(
          node =>
            node.nodeType !== Node.COMMENT_NODE &&
            !(node.nodeType === Node.TEXT_NODE && !node.textContent),
        )
        const placeholder = content.length === 1 && content[0].nodeName === 'BR'
        const value = placeholder ? '' : (el.textContent ?? '')
        el.removeAttribute('contenteditable')
        host.classList.remove('typing')
        el.style.cssText = css
        el.replaceChildren(...nodes)
        if (focus) host.focus({ preventScroll: true })
        if (!save || editingBlocked(w) || value === original || session.read() !== before) return
        const edits = []
        for (const child of item.children) {
          if (!('value' in child.node)) continue
          const range = child.node.sourceCodeLocation
          edits.push({
            start: range.startOffset,
            end: range.endOffset,
            text: edits.length ? '' : escapeText(value),
          })
        }
        if (!edits.length)
          edits.push({
            start: loc.startTag.endOffset,
            end: loc.startTag.endOffset,
            text: escapeText(value),
          })
        if (/^\s|\s$|  |[\n\t]/.test(value)) edits.push(stylePatch(item, 'white-space', 'pre-wrap'))
        try {
          session.apply(before, edits, [path])
        } catch {
          w.shell.querySelector('output').textContent = 'Invalid text'
        }
      }
      cancel = () => finish(false)
      active = el
      w.select(path)
      el.contentEditable = 'plaintext-only'
      host.classList.add('typing')
      el.style.whiteSpace = 'pre-wrap'
      el.style.userSelect = 'text'
      el.style.outline = '1px solid #245bdd'
      el.addEventListener(
        'compositionstart',
        () => {
          composing++
        },
        { signal },
      )
      el.addEventListener(
        'compositionend',
        () => {
          composing = Math.max(0, composing - 1)
        },
        { signal },
      )
      el.addEventListener('blur', () => finish(!composing), { signal })
      el.addEventListener(
        'keydown',
        e => {
          e.stopPropagation()
          if (composing || e.isComposing || e.keyCode === 229) {
            // Candidate confirmation must not insert a paragraph or finish editing.
            if (e.key === 'Enter') e.preventDefault()
            return
          }
          if (e.key === 'Escape' || e.key === 'Enter') {
            e.preventDefault()
            finish(e.key === 'Enter', true)
          }
        },
        { signal },
      )
      el.addEventListener(
        'paste',
        e => {
          e.preventDefault()
          const text = e.clipboardData?.getData('text/plain') ?? ''
          // Native HTML insertion normalizes trailing line breaks in Firefox.
          if (!text) return
          const selection = doc.getSelection()
          if (!selection?.rangeCount) return
          const range = selection.getRangeAt(0)
          range.deleteContents()
          const node = doc.createTextNode(text)
          range.insertNode(node)
          selection.collapse(node, text.length)
        },
        { signal },
      )
      el.focus({ preventScroll: true })
      doc.getSelection()?.collapse(el, el.childNodes.length)
      return true
    }
    const stop = w.register(-100, ({ event: e }) => {
      if (active) return true
      if (
        editingBlocked(w) ||
        !('key' in e) ||
        e.type !== 'keydown' ||
        e.isComposing ||
        e.key !== 'Enter' ||
        e.shiftKey ||
        w.tool !== 'Select' ||
        e.target instanceof HTMLButtonElement
      )
        return false
      if (session.selection().length !== 1 || !begin(session.selection()[0])) return false
      e.preventDefault()
      return true
    })
    editors.set(w, path => !active && begin(path))
    const changed = session.onChange(() => cancel())
    return () => {
      stop()
      changed()
      cancel()
      editors.delete(w)
    }
  }

  /* ── workspace/tools.mount ── */

  const mount = shell => {
    const w = workspace(shell)
    const cleanups = [drawing(w), clipboard(w), textEditing(w)]
    return () => cleanups.reverse().forEach(fn => fn())
  }

  /* ── workspace/layers ── */

  const layersKey = path => path.join('.')
  const instance = item =>
    !!item.instancePath || ('tagName' in item.node && item.node.tagName === 'ui-use')
  // What a row's glyph says: an instance, a board, a flex direction, a picture, text or a box.
  function glyph(item, parent) {
    const style = name => item.styles.find(d => d.property === name)?.value
    if (instance(item)) return icon('Component')
    if (style('display')?.endsWith('flex'))
      return icon('Flow', style('flex-direction')?.startsWith('column') ? 0 : 3)
    if (item.path.length === 1) return icon('Frame')
    if (style('background-image')) return icon('Image')
    return icon(!parent && 'tagName' in item.node && item.node.tagName === 'span' ? 'Text' : 'Box')
  }
  const element = item =>
    'tagName' in item.node && !['style', 'template'].includes(item.node.tagName)

  const mountLayers = (shell, session) => {
    const w = workspace(shell)
    const { layers, assets, inspector } = w.regions
    const controller = new AbortController()
    const { signal } = controller
    const closed = new Set()
    const search = el('input', { placeholder: 'Search layers', ariaLabel: 'Search layers' })
    const tree = el('div', { role: 'tree', ariaMultiSelectable: 'true' })
    layers.append(el('label', { className: 'search' }, icon('Search'), search), tree)
    let inspect = false
    let drag
    let target
    let items = new Map()
    function locked(item, include = true) {
      return item.path.some((_, i) => {
        const parent = items.get(layersKey(item.path.slice(0, i + 1)))
        return parent && (include || parent !== item) && attr(parent, 'inert') !== undefined
      })
    }
    function change(item, name, value) {
      const edit = attribute(sourceOf(item), name, value)
      if (value === null && w.view.html[edit.start - 1] === ' ') edit.start--
      session.apply(w.view.html, [edit], session.selection())
    }
    let scrolled = 0
    function details() {
      const path = session.selection().at(-1)
      const item = path && items.get(layersKey(path))
      const board = path && w.board(path)
      const name = shell.querySelector('strong')
      name.textContent = board?.name.textContent || 'Canvas'
      name.title = 'Artboard / ' + name.textContent
      shell.querySelector('small').textContent =
        w.boards.length + (w.boards.length === 1 ? ' artboard' : ' artboards')
      // An empty panel would forget how far it was scrolled.
      scrolled ||= inspector.parentElement.scrollTop
      inspector.replaceChildren()
      const heading = document.createElement('h3')
      heading.textContent = item ? label(item) : 'Canvas'
      inspector.append(heading)
      // The other parts of the panel follow. Only the last of several redraws still has its title in it.
      queueMicrotask(() => {
        if (!heading.isConnected) return
        shell.dispatchEvent(new Event('inspect'))
        inspector.parentElement.scrollTop = scrolled
        scrolled = 0
      })
      if (!item) return
      const el = w.element(item.path)
      if (!inspect) {
        const field = document.createElement('input')
        field.setAttribute('aria-label', 'Rename layer')
        field.defaultValue = label(item)
        field.disabled = locked(item)
        field.onchange = () => change(item, 'title', field.value || null)
        field.onkeydown = e => leave(e, field, label(item))
        heading.replaceChildren(field)
      }
      function group(name, value, cls = '') {
        const h = document.createElement('h4'),
          code = document.createElement('code')
        h.textContent = name
        code.className = cls
        code.textContent = value
        inspector.append(h, code)
      }
      if (inspect) {
        group('Text', el?.textContent || '—')
        group('Authored CSS', attr(item, 'style')?.replace(/(;base64,)[^)]+/g, '$1…') || 'None')
        group('Measured geometry', '', 'measure')
        const css = el && el.ownerDocument.defaultView.getComputedStyle(el)
        group(
          'Inherited tokens',
          css
            ? Array.from(css)
                .filter(k => k.startsWith('--'))
                .map(k => k + ': ' + css.getPropertyValue(k))
                .join('\n') || 'None'
            : 'None',
        )
      }
      w.invalidate()
    }
    shell.addEventListener(
      'geometry',
      () => {
        const code = inspector.querySelector('.measure')
        if (!code) return
        const p = session.selection().at(-1)
        const r = p && w.element(p)?.getBoundingClientRect()
        code.textContent = r
          ? [r.x, r.y, r.width, r.height]
              .map((n, i) => ['X', 'Y', 'W', 'H'][i] + ' ' + Number(n.toFixed(2)) + 'px')
              .join('   ')
          : 'Unavailable'
      },
      { signal },
    )
    function clear() {
      if (target) delete target.dataset.drop
      target = undefined
    }
    function move(from, to, where) {
      const holds = (a, b) => a.every((v, i) => b[i] === v)
      if (!('tagName' in to.node) || locked(from) || locked(to) || holds(from.path, to.path)) return
      if (to.instancePath && where === 'inside') return
      const selected = session.selection()
      const active = selected.some(p => layersKey(p) === layersKey(from.path))
        ? selected
        : [from.path]
      // A row that holds the place it would go to stays where it is.
      const free = active.filter(p => {
        const item = items.get(layersKey(p))
        return (
          item &&
          !locked(item) &&
          !holds(p, to.path) &&
          !(item.instancePath && item.instancePath.length < p.length)
        )
      })
      // A row travels with a parent that moves. The rest go in source order.
      const paths = free
        .filter(p => !free.some(q => q.length < p.length && holds(q, p)))
        .sort((a, b) => a.find((v, i) => v !== b[i]) - b.find((v, i) => v !== a[i]))
      const parent = where === 'inside' ? to.path : to.path.slice(0, -1)
      const place = where === 'inside' ? {} : { [where]: to.path }
      commit(
        w,
        paths.map(path => ({ kind: 'move', path, parent, ...place })),
        { select: active },
      )
    }
    function selectRows() {
      const selected = session.selection().map(layersKey)
      for (const row of tree.querySelectorAll('[role=treeitem]')) {
        const id = row.dataset.path
        row.setAttribute('aria-selected', String(selected.includes(id)))
        // Rows under a selected one are tinted with it.
        row.toggleAttribute(
          'data-in',
          selected.some(p => id.startsWith(p + '.')),
        )
      }
      details()
    }
    function render() {
      tree.replaceChildren()
      const query = search.value.toLowerCase()
      const rows = []
      let depth = 1
      function visit(item) {
        if (!element(item)) return
        const children = item.instancePath ? [] : item.children.filter(element)
        const name = label(item)
        const id = layersKey(item.path)
        if (query && ![...walk([item])].some(i => label(i).toLowerCase().includes(query))) return
        const row = document.createElement('div')
        row.dataset.path = id
        row.setAttribute('role', 'treeitem')
        row.setAttribute('aria-level', String(item.path.length))
        row.style.setProperty('--level', String(item.path.length - 1))
        depth = Math.max(depth, item.path.length)
        const collapsed = !query && closed.has(id)
        function action(title, fn, on = false) {
          const b = document.createElement('button')
          b.classList.toggle('on', on)
          b.title = title + ' ' + name
          b.setAttribute('aria-label', b.title)
          b.append(icon(title))
          b.onclick = fn
          row.append(b)
          return b
        }
        function expand(value) {
          if (value) closed.delete(id)
          else closed.add(id)
          render()
          tree.querySelector('[data-path="' + id + '"] .layer')?.focus()
        }
        if (children.length) {
          row.setAttribute('aria-expanded', String(!collapsed))
          action(collapsed ? 'Expand' : 'Collapse', () => expand(collapsed))
        } else row.append(document.createElement('span'))
        const b = document.createElement('button')
        b.className = 'layer'
        b.setAttribute('aria-label', name)
        b.title = name
        b.append(glyph(item, !!children.length), name)
        row.classList.toggle('instance', instance(item))
        b.onclick = e => w.select(item.path, e.shiftKey)
        b.ondblclick = () => {
          inspect = false
          tabs('right', 0)
          inspector.querySelector('[aria-label="Rename layer"]')?.select()
        }
        b.onkeydown = e => {
          const i = rows.indexOf(b)
          if (e.key === 'ArrowRight' && children.length && collapsed) return expand(true)
          if (e.key === 'ArrowLeft' && children.length && !collapsed) return expand(false)
          if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return
          e.preventDefault()
          const next =
            e.key === 'ArrowLeft'
              ? tree.querySelector('[data-path="' + layersKey(item.path.slice(0, -1)) + '"] .layer')
              : rows[i + (e.key === 'ArrowUp' ? -1 : 1)]
          if (next) {
            next.focus()
            w.select(items.get(next.parentElement.dataset.path).path, e.shiftKey)
          }
        }
        rows.push(b)
        row.append(b)
        const hidden = attr(item, 'hidden') !== undefined,
          inert = attr(item, 'inert') !== undefined
        action(
          inert ? 'Unlock' : 'Lock',
          () => change(item, 'inert', inert ? null : ''),
          inert,
        ).disabled = locked(item, false)
        action(
          hidden ? 'Show' : 'Hide',
          () => change(item, 'hidden', hidden ? null : ''),
          hidden,
        ).disabled = locked(item)
        row.classList.toggle('muted', hidden || locked(item))
        b.draggable = !locked(item)
        b.ondragstart = e => {
          drag = item
          e.dataTransfer.setData('text/plain', id)
        }
        b.ondragend = () => {
          clear()
          drag = undefined
        }
        // WebKit sends no dragover on the way into a child, such as the glyph.
        row.ondragenter = row.ondragover = e => {
          clear()
          if (!drag || locked(item) || drag.path.every((v, i) => item.path[i] === v)) return
          e.preventDefault()
          const offset = e.clientY - row.getBoundingClientRect().top
          row.dataset.drop = offset < 9 ? 'before' : offset > 19 ? 'after' : 'inside'
          target = row
        }
        row.ondragleave = e => {
          if (!row.contains(e.relatedTarget)) clear()
        }
        row.ondrop = e => {
          e.preventDefault()
          if (drag && target === row) move(drag, item, row.dataset.drop)
          clear()
          drag = undefined
        }
        tree.append(row)
        if (!collapsed) children.forEach(visit)
      }
      w.view.roots.forEach(visit)
      tree.style.setProperty('--depth', String(Math.max(1, depth - 1)))
      selectRows()
    }
    function refresh() {
      items = new Map([...walk(w.view.roots)].map(i => [layersKey(i.path), i]))
      render()
    }
    const tabbed = side =>
      shell.querySelectorAll(side === 'left' ? '[data-tab]' : '.right nav button')
    function tabs(side, index) {
      tabbed(side).forEach((b, i) => b.setAttribute('aria-pressed', String(i === index)))
      if (side === 'left') {
        layers.hidden = !!index
        assets.hidden = !index
      } else {
        inspect = !!index
        details()
      }
    }
    const small = matchMedia('(max-width:899px)')
    const panels = ['left', 'right'].map(side => {
      const panel = shell.querySelector('.' + side)
      const toggle = shell.querySelector('.' + side + '-toggle')
      const controls = () =>
        Array.from(
          panel.querySelectorAll('button:enabled,input:enabled,select:enabled,[tabindex="0"]'),
        ).filter(el => el.getClientRects().length)
      function show(open) {
        panel.hidden = !open
        toggle.setAttribute('aria-expanded', String(open))
      }
      show(!small.matches)
      small.addEventListener('change', () => show(!small.matches), { signal })
      toggle.onclick = () => {
        if (small.matches) for (const other of panels) if (other.panel !== panel) other.show(false)
        show(panel.hidden)
        if (!panel.hidden) controls()[0]?.focus()
      }
      panel.addEventListener(
        'keydown',
        e => {
          if (!small.matches || e.key !== 'Tab' || e.shiftKey) return
          if (e.target === controls().at(-1)) {
            e.preventDefault()
            toggle.focus()
          }
        },
        { signal },
      )
      // A rail button also opens its panel when that is closed.
      tabbed(side).forEach(
        (b, i) =>
          (b.onclick = () => {
            tabs(side, i)
            if (panel.hidden) toggle.click()
          }),
      )
      tabs(side, 0)
      const handle = panel.querySelector('i')
      let start = 0,
        width = 0,
        pointer = -1
      handle.onpointerdown = e => {
        e.preventDefault()
        start = e.clientX
        width = panel.offsetWidth
        pointer = e.pointerId
        handle.setPointerCapture(pointer)
      }
      handle.onpointermove = e => {
        if (!handle.hasPointerCapture(e.pointerId)) return
        const size =
          Math.max(
            200,
            Math.min(innerWidth * 0.4, width + (e.clientX - start) * (side === 'left' ? 1 : -1)),
          ) + 'px'
        panel.style.width = size
        // Not inherited by the panel: that would restyle every row in it.
        toggle.parentElement.style.setProperty('--panel', size)
      }
      signal.addEventListener('abort', () => {
        if (pointer >= 0 && handle.hasPointerCapture(pointer)) handle.releasePointerCapture(pointer)
      })
      return { panel, show, toggle }
    })
    function dismiss(e) {
      if (
        e.isComposing ||
        e.key !== 'Escape' ||
        !small.matches ||
        shell.querySelector(':popover-open,:is(select:open)') ||
        e.target?.closest?.('dialog')
      )
        return
      const open = panels.find(p => !p.panel.hidden)
      if (open) {
        if (e.target instanceof HTMLInputElement) e.target.value = e.target.defaultValue
        e.stopImmediatePropagation()
        open.show(false)
        open.toggle.focus()
        return true
      }
    }
    shell.addEventListener('keydown', dismiss, { capture: true, signal })
    const stopDrawer = w.register(
      -120,
      ({ event }) => 'key' in event && event.type === 'keydown' && !!dismiss(event),
    )
    for (const b of shell.querySelectorAll('[data-icon]')) {
      b.title ||= b.ariaLabel || b.textContent || ''
      b.prepend(icon(b.dataset.icon, b.classList.contains('right-toggle') ? 2 : 0))
    }
    search.oninput = render
    refresh()
    const stop = session.onChange(refresh)
    const deselect = session.onSelection(() => {
      let changed = false
      for (const p of session.selection())
        for (let i = 1; i < p.length; i++)
          changed = closed.delete(layersKey(p.slice(0, i))) || changed
      if (changed) render()
      else selectRows()
    })
    return () => {
      stopDrawer()
      stop()
      deselect()
      controller.abort()
    }
  }

  /* ── canvas/navigation ── */

  // Firefox reports mouse wheels in lines. Trackpad pinches arrive as Ctrl+wheel
  // with small deltas, so the zoom step is clamped rather than scaled down.
  function wheelIntent(e, page) {
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? page : 1
    let dx = e.deltaX * unit,
      dy = e.deltaY * unit
    if (e.ctrlKey || e.metaKey)
      return { kind: 'zoom', factor: Math.exp(-Math.max(-20, Math.min(20, dy)) * 0.01) }
    if (e.shiftKey && !dx) {
      dx = dy
      dy = 0
    }
    return { kind: 'pan', dx: 0 - dx, dy: 0 - dy }
  }

  // Boxes are scaled and relative to the surface, which sits at x, y in the view.
  function keepVisible(x, y, boards, view, margin = 64) {
    let best = { x, y },
      nearest = Infinity
    if (!view.width || !view.height) return best
    const clamp = (value, start, size, extent) => {
      const show = Math.min(margin, size)
      return Math.max(show - start - size, Math.min(extent - show - start, value))
    }
    for (const b of boards) {
      const cx = clamp(x, b.left, b.width, view.width),
        cy = clamp(y, b.top, b.height, view.height)
      const distance = Math.hypot(cx - x, cy - y)
      if (distance < nearest) {
        nearest = distance
        best = { x: cx, y: cy }
      }
    }
    return best
  }

  /* ── canvas/select ── */

  const key = path => path.join('.')

  // What a click on `hit` selects: the hit itself with Cmd or Ctrl, else the
  // layer on the way to it that sits beside the last selected one, or the
  // board's own child when the selection is elsewhere.
  function scoped(w, hit, deep) {
    hit = lookup(w, hit)?.instancePath ?? hit
    if (deep) return hit
    const last = w.session.selection().at(-1)
    let n = 1
    if (last?.[0] === hit[0])
      while (n < last.length - 1 && n < hit.length - 1 && last[n] === hit[n]) n++
    return hit.slice(0, n + 1)
  }

  // One level under the selection, toward the hit.
  function deeper(w, hit) {
    const last = w.session.selection().at(-1)
    if (last && last.length < hit.length && last.every((n, i) => n === hit[i]))
      return hit.slice(0, last.length + 1)
  }

  // Enter selects the children, Shift+Enter the parent, Tab and Shift+Tab the
  // next and previous sibling.
  function keys(w, e) {
    const old = w.session.selection()
    if (
      e.type !== 'keydown' ||
      e.isComposing ||
      e.metaKey ||
      e.ctrlKey ||
      e.altKey ||
      (e.key !== 'Enter' && e.key !== 'Tab') ||
      !old.length ||
      e.target.closest?.('button')
    )
      return false
    // An instance is one layer: nothing inside it can be selected.
    const layers = parent =>
      (parent.length ? (lookup(w, parent)?.children ?? []) : visibleRoots(w.view.roots)).filter(
        i =>
          'tagName' in i.node &&
          (!i.instancePath || key(i.instancePath) === key(i.path)) &&
          !locked(w, i.path),
      )
    const next = old
      .flatMap(path => {
        if (e.key === 'Enter')
          return e.shiftKey
            ? [path.slice(0, -1)]
            : lookup(w, path)?.instancePath
              ? []
              : layers(path).map(i => i.path)
        const all = layers(path.slice(0, -1)),
          i = all.findIndex(l => key(l.path) === key(path))
        return [i < 0 ? path : all[(i + (e.shiftKey ? all.length - 1 : 1)) % all.length].path]
      })
      .filter((p, i, a) => p.length && a.findIndex(q => key(q) === key(p)) === i)
    if (!next.length) return false
    w.session.select(next)
    return true
  }

  /* ── canvas/viewport ── */

  // Safari reports trackpad pinches as gesture events, which TypeScript omits. It
  // loses one that goes from a board to the canvas around it, as handles do under a
  // zoom. So there the canvas takes the pointer for its boards, as it does for Hand.

  const mountViewport = (shell, session) => {
    const w = workspace(shell)
    const host = shell.querySelector('.canvas')
    const surface = host.querySelector('.surface')
    const svg = w.regions.svg
    const outlines = document.createElementNS(svg.namespaceURI, 'g')
    svg.append(outlines)
    host.classList.toggle('whole', 'GestureEvent' in window)
    const abort = new AbortController()
    const { signal } = abort
    const button = id => shell.querySelector('[data-action="' + id + '"]')
    let x = 0,
      y = 0,
      raf = 0,
      space = false,
      pinch = 1
    let hover
    // The last press, to tell a double press: pointerdown carries no click count.
    let tap = { t: 0, x: 0, y: 0 }
    // Frames follow their boards' live roots, so a gesture can move and
    // resize a board before the source changes.
    function place() {
      boxes(w.boards).forEach((box, i) => {
        const { style } = w.boards[i].frame
        for (const [key, value] of [
          ['left', box.x],
          ['top', box.y],
          ['width', box.width],
          ['height', box.height],
        ])
          if (style[key] !== value + 'px') style[key] = value + 'px'
      })
    }
    function paint() {
      // Apply the latest pointer move first, so layers, outlines and guides
      // are measured and drawn in the same frame.
      try {
        w.drag.flush()
      } finally {
        raf = 0
      }
      place()
      const origin = host.getBoundingClientRect()
      const labels = w.boards.map(b => b.frame.getBoundingClientRect())
      const boxes = session.selection().map(p => ({ kind: 'selection', r: frameOf(w, p) }))
      // Source can restore a selection while its iframe is display:none.
      // Re-evaluate visibility on layout changes as well as selection changes.
      const focus = button('focus')
      focus.disabled = !boxes.some(({ r }) => r)
      focus.title = focus.disabled ? 'Select a visible layer to fit' : 'Fit selection'
      if (hover) boxes.push({ kind: 'hover', r: frameOf(w, hover) })
      w.boards.forEach(({ name }, i) => {
        name.style.transform =
          'translate(' +
          (labels[i].left - origin.left) +
          'px,' +
          (labels[i].top - origin.top - 28) +
          'px)'
      })
      let count = 0
      for (const { kind, r } of boxes) {
        if (!r) continue
        const rect =
          outlines.children[count] || document.createElementNS('http://www.w3.org/2000/svg', 'rect')
        rect.dataset.testid = kind
        for (const [k, v] of Object.entries({
          x: r.x - origin.x,
          y: r.y - origin.y,
          width: r.width,
          height: r.height,
        }))
          rect.setAttribute(k, String(v))
        // An outline is the layer's own box, turned around its centre.
        if (r.angle)
          rect.setAttribute(
            'transform',
            'rotate(' + r.angle + ' ' + (r.cx - origin.x) + ' ' + (r.cy - origin.y) + ')',
          )
        else rect.removeAttribute('transform')
        if (!rect.parentNode) outlines.append(rect)
        count++
      }
      while (outlines.children.length > count) outlines.lastElementChild.remove()
      shell.dispatchEvent(new Event('geometry'))
    }
    const invalidate = (w.invalidate = () => {
      if (!raf && !signal.aborted) raf = requestAnimationFrame(paint)
    })
    function update() {
      ;({ x, y } = keepVisible(
        x,
        y,
        w.boards.map(({ frame: f }) => ({
          left: f.offsetLeft * w.zoom,
          top: f.offsetTop * w.zoom,
          width: f.offsetWidth * w.zoom,
          height: f.offsetHeight * w.zoom,
        })),
        { width: host.clientWidth, height: host.clientHeight },
      ))
      surface.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + w.zoom + ')'
      button('zoom').textContent = Math.round(w.zoom * 100) + '%'
      invalidate()
    }
    function scale(level, cx = host.clientWidth / 2, cy = host.clientHeight / 2) {
      w.drag.cancel()
      const z = Math.max(0.02, Math.min(16, level))
      x = cx - ((cx - x) * z) / w.zoom
      y = cy - ((cy - y) * z) / w.zoom
      w.zoom = z
      update()
    }
    w.fit = (selected = false) => {
      const boxes = selected
        ? session.selection().flatMap(p => w.box(p) ?? [])
        : w.boards.map(b => b.frame.getBoundingClientRect())
      if (!boxes.length || !host.clientWidth) return
      const left = Math.min(...boxes.map(r => r.left)),
        top = Math.min(...boxes.map(r => r.top))
      const width = Math.max(...boxes.map(r => r.right)) - left,
        height = Math.max(...boxes.map(r => r.bottom)) - top
      const r = host.getBoundingClientRect()
      x += r.x + host.clientWidth / 2 - left - width / 2
      y += r.y + host.clientHeight / 2 - top - height / 2
      scale(
        Math.min(
          selected ? 16 : 1,
          ((host.clientWidth - 64) * w.zoom) / width,
          ((host.clientHeight - 120) * w.zoom) / height,
        ),
      )
    }
    // A mouse zoom should leave Space available for immediate panning.
    for (const id of ['in', 'out', 'half', 'reset', 'double', 'fit', 'focus']) {
      button(id).addEventListener(
        'click',
        e => {
          if (e.detail) host.focus({ preventScroll: true })
        },
        { signal },
      )
    }
    button('in').onclick = () => scale(w.zoom * 2)
    button('out').onclick = () => scale(w.zoom / 2)
    for (const [id, level] of [
      ['half', 0.5],
      ['reset', 1],
      ['double', 2],
    ])
      button(id).onclick = () => scale(level)
    button('fit').onclick = () => w.fit()
    button('focus').onclick = () => w.fit(true)
    function tools() {
      host.classList.toggle('hand', space || w.tool === 'Hand')
      for (const key of ['Select', 'Hand'])
        button(key).setAttribute('aria-pressed', String(w.tool === key))
    }
    for (const key of ['Select', 'Hand'])
      button(key).onclick = () => {
        w.tool = key
        tools()
        host.focus()
      }
    tools()
    function key(e) {
      // An open menu has the keys: Escape closes it and nothing else.
      if (
        e.isComposing ||
        shell.querySelector(':popover-open') ||
        e.target?.closest?.('dialog,input,textarea,select,[contenteditable]')
      )
        return
      // Space only arms panning. Any other key acts on the layers as they were
      // before the drag, so nudge and Enter never read a half-dragged layer.
      if (
        e.type === 'keydown' &&
        w.drag.active &&
        e.code !== 'Space' &&
        !['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)
      ) {
        const escape = e.key === 'Escape'
        w.drag.cancel(escape)
        if (escape) {
          e.preventDefault()
          return
        }
      }
      if (w.route({ event: e, x: 0, y: 0 })) return
      if (keys(w, e)) return e.preventDefault()
      if (
        e.code === 'Space' &&
        !(e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible'))
      ) {
        e.preventDefault()
        // Pressed during a drag, Space is the drag's own: it arms no panning.
        w.space = e.type === 'keydown'
        space = w.space && (space || !w.drag.active)
        tools()
      }
      if (e.type === 'keydown' && e.key === 'Escape') {
        const path = session.selection().at(-1)
        if (path) session.select(path.length > 1 ? [path.slice(0, -1)] : [])
        else button('done').click()
      }
    }
    function bodyKey(e) {
      if (
        e.target === document.body &&
        document.querySelector('.artboard') === shell &&
        !host.closest('[hidden],[inert]')
      )
        key(e)
    }
    document.addEventListener('keydown', bodyKey, { signal })
    document.addEventListener('keyup', bodyKey, { signal })
    shell.addEventListener('keydown', key, { signal })
    shell.addEventListener('keyup', key, { signal })
    window.addEventListener(
      'blur',
      () => {
        w.drag.cancel()
        if (!document.activeElement?.matches('iframe')) {
          space = w.space = false
          tools()
        }
      },
      { signal },
    )
    function route(target, b) {
      const opts = { signal: b?.controller.signal ?? signal, passive: false }
      // WebKit can deliver a mouse press without pointerdown just after
      // native drag-and-drop. Normal pointer presses take precedence.
      let pointerPressed = false
      let pressed
      if (!b)
        host.addEventListener(
          'mousedown',
          e => {
            if (w.drag.active || pointerPressed || e.button !== 0 || space || w.tool !== 'Select')
              return
            const path = e.target === host && w.hit(e.clientX, e.clientY)
            if (!path) return
            e.preventDefault()
            host.focus({ preventScroll: true })
            w.select(scoped(w, path, e.metaKey || e.ctrlKey), e.shiftKey)
          },
          opts,
        )
      // A middle press would otherwise start native autoscroll on Windows.
      target.addEventListener(
        'mousedown',
        e => {
          if (e.button === 1) e.preventDefault()
        },
        opts,
      )
      // Events inside a board carry unscaled frame coordinates.
      function zoomAt(e, level) {
        const r = host.getBoundingClientRect(),
          f = b?.frame.getBoundingClientRect()
        const cx = f ? f.left + e.clientX * w.zoom : e.clientX,
          cy = f ? f.top + e.clientY * w.zoom : e.clientY
        scale(level, cx - r.x, cy - r.y)
      }
      target.addEventListener(
        'wheel',
        event => {
          const e = event
          e.preventDefault()
          if (w.drag.active) return
          const intent = wheelIntent(e, host.clientHeight)
          if (intent.kind === 'zoom') zoomAt(e, w.zoom * intent.factor)
          else {
            x += intent.dx
            y += intent.dy
            update()
          }
        },
        opts,
      )
      for (const type of ['gesturestart', 'gesturechange', 'gestureend'])
        target.addEventListener(
          type,
          event => {
            const e = event
            e.preventDefault()
            if (w.drag.active) return
            // After a pinch in a board the next one starts from an old scale, or from 0.
            if (type === 'gesturestart') pinch = w.zoom / e.scale
            else if (type === 'gesturechange' && e.scale) zoomAt(e, pinch * e.scale)
          },
          opts,
        )
      for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'])
        target.addEventListener(
          type,
          event => {
            const e = event
            if (type === 'pointerdown') pointerPressed = true
            // The browser closes a menu on a press outside it, but not on one in a frame.
            if (b && type === 'pointerdown')
              for (const menu of shell.querySelectorAll(':popover-open')) menu.hidePopover()
            if (type === 'pointerup' || type === 'pointercancel' || !e.buttons)
              pointerPressed = false
            const f = b?.frame.getBoundingClientRect()
            const cx = f ? f.left + e.clientX * w.zoom : e.clientX,
              cy = f ? f.top + e.clientY * w.zoom : e.clientY
            if (w.drag.feed(e, cx, cy)) {
              // A second pointer must not move focus into the board, which blurs the window.
              if (type === 'pointerdown') e.preventDefault()
              return
            }
            if (!b && e.target.closest('button')) return
            // A layer press captures on the board root, or on the canvas. What is left
            // of a cancelled press still belongs to the pressed layer.
            const root = b?.doc.documentElement ?? host
            const rest =
              e.target === root &&
              pressed?.id === e.pointerId &&
              root.hasPointerCapture(e.pointerId)
            // The frame already hit-tested this event. Repeating the hit test
            // with rounded client coordinates can select an adjacent layer.
            const item = b?.paths.get(e.target)
            const raw = rest ? pressed.raw : (item?.instancePath ?? item?.path ?? w.hit(cx, cy))
            if (type === 'pointerdown') pressed = { id: e.pointerId, raw }
            const deep = e.metaKey || e.ctrlKey
            let path = raw && scoped(w, raw, deep)
            if (type === 'pointerdown' && e.button === 0) {
              // A press on a resize handle is no half of a double press: the handle
              // is redrawn after it, so the next press lands on the layer below.
              const now = Date.now(),
                grip = e.target.closest('[data-handle],[data-rotate]')
              const twice = !grip && now - tap.t < 500 && Math.hypot(cx - tap.x, cy - tap.y) < 4
              tap = { t: twice || grip ? 0 : now, x: cx, y: cy }
              // A double press edits the selected text layer, else goes one level
              // deeper. Cmd or Ctrl already reached the deepest layer.
              if (twice && raw && !e.shiftKey && !space && w.tool === 'Select') {
                const old = session.selection()
                if (old.length === 1 && old[0].join('.') === raw.join('.') && edit(w, raw))
                  return e.preventDefault()
                if (!deep) path = deeper(w, raw) ?? path
              }
            }
            if (w.route({ event: e, x: cx, y: cy, path, hit: raw })) return
            if (type === 'pointermove') {
              hover = space || w.tool === 'Hand' ? undefined : path
              invalidate()
            }
            if (type !== 'pointerdown' || e.button > 1) return
            const hand = space || w.tool === 'Hand' || e.button === 1
            e.preventDefault()
            host.focus({ preventScroll: true })
            if (!hand && path) return w.select(path, e.shiftKey)
            // Select handles its own presses. What is left pans: Hand, Space, the
            // middle button, and a drawing tool outside the boards.
            const ox = cx - x,
              oy = cy - y
            w.drag.begin(e.target, e, cx, cy, {
              move(_, px, py) {
                x = px - ox
                y = py - oy
                update()
              },
              commit() {},
              click: hand || e.shiftKey ? undefined : () => session.select([]),
            })
          },
          opts,
        )
    }
    route(host)
    host.addEventListener(
      'pointerleave',
      () => {
        hover = undefined
        invalidate()
      },
      { signal },
    )
    const observer = new ResizeObserver(entries => {
      if (entries.some(e => e.target === host)) update()
      else invalidate()
    })
    window.addEventListener('scroll', invalidate, { capture: true, signal })
    function refresh() {
      w.drag.cancel()
      hover = undefined
      observer.disconnect()
      observer.observe(host)
      w.view = project(session.read())
      const items = visibleRoots(w.view.roots)
      while (w.boards.length > items.length) {
        const old = w.boards.pop()
        old.controller.abort()
        old.name.remove()
        old.frame.remove()
      }
      items.forEach((item, i) => {
        let b = w.boards[i]
        if (!b) {
          const name = document.createElement('button')
          name.className = 'board-name'
          host.append(name)
          b = { ...createFrame(surface), name, item, controller: new AbortController() }
          w.boards.push(b)
          const options = { signal: b.controller.signal }
          route(b.doc, b)
          b.doc.addEventListener('keydown', key, options)
          b.doc.addEventListener('keyup', key, options)
          b.doc.addEventListener('scroll', invalidate, { ...options, capture: true })
          b.doc.fonts.addEventListener('loadingdone', invalidate, options)
          b.doc.fonts.ready.then(invalidate)
          // The press selects and can drag the board. A click from the keyboard has no press.
          name.onpointerdown = e => grab(w, b, e)
          name.onclick = e => {
            if (!e.detail) w.select(b.item.path, e.shiftKey)
          }
        }
        b.item = item
        b.name.textContent = label(item) || 'Board ' + (i + 1)
        b.draw([item])
        b.name.disabled = !!b.doc.body.firstElementChild?.hasAttribute('inert')
        // The viewer leaves the board's place out. An instance has none.
        const root = b.elements.get(String(item.path[0]))
        if (root && !item.instancePath)
          for (const key of ['x', 'y']) {
            const value = attr(item, key)
            if (value !== undefined) root.setAttribute(key, value)
          }
        observer.observe(b.frame)
        for (const el of b.elements.values()) observer.observe(el)
      })
      place()
      update()
    }
    refresh()
    function center() {
      // The first board, wherever it stands on the surface.
      const f = w.boards[0]?.frame.style,
        n = (value, fallback) => (value ? parseFloat(value) : fallback)
      // On whole pixels, or the board is blurred.
      x = Math.round((host.clientWidth - n(f?.width, 640)) / 2) - n(f?.left, 0)
      y = Math.max(36, Math.round((host.clientHeight - n(f?.height, 480)) / 2)) - n(f?.top, 0)
      w.zoom = 1
      update()
    }
    center()
    // Fit multi-board documents before the first interaction. A delayed fit
    // could otherwise rescale a file opened immediately after launch.
    if (w.boards.length > 1) w.fit()
    shell.addEventListener('center', center, { signal })
    const stop = session.onChange(refresh),
      unselect = session.onSelection(() => {
        w.drag.cancel()
        invalidate()
      })
    return () => {
      w.drag.cancel()
      abort.abort()
      stop()
      unselect()
      observer.disconnect()
      cancelAnimationFrame(raf)
      for (const b of w.boards) {
        b.controller.abort()
        b.frame.remove()
        b.name.remove()
      }
      outlines.remove()
    }
  }

  /* ── editor ── */

  const features = [gesturesMount, guidesMount, componentsMount, variablesMount, layoutMount, mount]
  const mountEditor = (root, session, host = {}) => {
    const controller = new AbortController()
    const { signal } = controller
    const shell = document.createElement('section')
    shell.className = 'artboard'
    // Only static controls are authored here. File contents never enter this template.
    shell.innerHTML = `<nav class="rail" aria-label="Editor">
    <button data-icon="Menu" data-action="menu">Commands</button>
    <button data-icon="Layers" data-tab>Layers</button><button data-icon="Assets" data-tab>Assets</button><hr>
    <button data-icon="Save" data-action="save">Save</button><button data-icon="Undo" data-action="undo">Undo</button><button data-icon="Redo" data-action="redo">Redo</button></nav>
    <header><div><strong></strong><small></small><button class="toggle left-toggle" data-icon="Panel" aria-label="Toggle layers"></button></div>
    <div><button class="toggle right-toggle" data-icon="Panel" aria-label="Toggle inspector"></button>
    <button data-action="zoom" title="Zoom">100%</button><button class="primary" data-action="done">Done</button></div></header>
    <div class="tools"><div class="palette"><button data-action="Select" data-icon="Select" title="Select (V)">Select</button><button data-action="Hand" data-icon="Hand" title="Hand (H)">Hand</button><button data-action="add" data-icon="Board" title="Add artboard (B)">Add artboard</button></div>
    <div class="mode"><button data-action="design" data-icon="Design">Design</button><button data-action="source" data-icon="Code">Source</button></div></div>
    <div class="studio">
    <aside aria-label="Layers" class="left"><div class="layers"></div><div class="assets" hidden></div><i></i></aside>
    <div class="canvas" tabindex="0"><div class="surface"></div>
    <svg class="overlay" width="100%" height="100%"></svg></div>
    <aside aria-label="Inspector" class="right"><nav><button>Design</button><button>Inspect</button></nav>
    <div class="inspector"></div><i></i></aside></div>
    <section class="source" hidden><label>HTML draft<textarea spellcheck="false"></textarea></label>
    <button class="primary">Apply</button></section>
    <pre hidden aria-label="Invalid HTML"></pre>
    <footer><output role="status"></output><button hidden>Restore</button></footer>
    <div class="menu main-menu" popover><button data-action="open">Open</button><button data-action="new">New board</button></div>
    <div class="menu zoom-menu" popover><button data-action="in" autofocus>Zoom in</button><button data-action="out">Zoom out</button><button data-action="fit" title="Fit all">Fit all</button><button data-action="focus">Fit selection</button><hr><button data-action="half">Zoom to 50%</button><button data-action="reset">Zoom to 100%</button><button data-action="double">Zoom to 200%</button></div>
    <input type="file" accept=".html,text/html" hidden><div class="dialogs"></div>`
    root.append(shell)
    const titled = ['open', 'new', 'save', 'undo', 'redo', 'design', 'source', 'done'].map(a =>
      shell.querySelector('[data-action=' + a + ']'),
    )
    const [open, newBoard, save, undo, redo, design, source, done] = titled
    const apply = shell.querySelector('.source>button')
    const restore = shell.querySelector('footer button')
    const add = shell.querySelector('[data-action=add]')
    const w = new Workspace(shell, session)
    let overview = false
    const studio = shell.querySelector('.studio')
    const palette = shell.querySelector('.palette')
    const file = shell.querySelector('[type=file]')
    const draft = shell.querySelector('textarea')
    const panel = shell.querySelector('.source')
    const error = shell.querySelector('pre')
    const status = shell.querySelector('output')
    let raw = session.read(),
      sourceMode = false,
      invalid = false,
      pending = false
    const normalize = text => text.replace(/\r\n?/g, '\n')
    function display() {
      const dirty = raw !== session.read()
      save.disabled = dirty || invalid || pending
      undo.disabled = save.disabled || !session.canUndo()
      redo.disabled = save.disabled || !session.canRedo()
      newBoard.disabled = dirty || invalid || pending
      restore.hidden = !invalid && !dirty
      studio.hidden = sourceMode || invalid
      studio.inert = save.disabled || overview
      // The mode switch leads back out of Source: only the tools beside it wait.
      palette.inert = studio.inert
      shell.classList.toggle('code', studio.hidden)
      shell.classList.toggle('overview', overview)
      done.textContent = overview ? 'Edit' : 'Done'
      done.disabled = save.disabled
      open.hidden = !!host.onSave
      open.disabled = pending || (dirty && !invalid)
      host.onDraft?.(dirty || invalid ? raw : null)
      for (const button of titled) {
        const title = button.textContent
        button.title = button.disabled
          ? dirty || invalid
            ? 'Apply or restore the draft'
            : pending
              ? 'File operation in progress'
              : 'No available ' + title?.toLowerCase()
          : title || ''
      }
      w.invalidate()
      panel.hidden = !sourceMode
      error.hidden = !invalid
      design.setAttribute('aria-pressed', String(!sourceMode))
      source.setAttribute('aria-pressed', String(sourceMode))
    }
    function reset() {
      raw = session.read()
      draft.value = raw
      invalid = false
      error.textContent = ''
      status.textContent = ''
      display()
    }
    function reject(reason) {
      invalid = true
      error.textContent = raw
      status.textContent = reason instanceof Diagnostic ? reason.describe(raw) : String(reason)
      display()
    }
    function commit(text) {
      raw = text
      draft.value = raw
      const before = session.read()
      try {
        session.apply(before, [replaceAllSource(before, raw)])
        reset()
        if (!sourceMode) shell.dispatchEvent(new Event('center'))
      } catch (reason) {
        reject(reason)
      }
    }
    function click(button, action) {
      button.addEventListener('click', action, { signal })
    }
    click(open, () => file.click())
    file.addEventListener(
      'change',
      async () => {
        const chosen = file.files?.[0]
        if (!chosen) return
        file.value = ''
        pending = true
        open.disabled = apply.disabled = draft.disabled = true
        display()
        try {
          const data = await chosen.arrayBuffer()
          if (signal.aborted) return
          const text = new TextDecoder('utf-8', {
            fatal: true,
            ignoreBOM: true,
          }).decode(data)
          sourceMode = false
          commit(text)
        } catch (reason) {
          if (!signal.aborted) reject(reason)
        } finally {
          pending = false
          if (!signal.aborted) {
            open.disabled = apply.disabled = draft.disabled = false
            display()
          }
        }
      },
      { signal },
    )
    click(save, async () => {
      if (host.onSave) {
        pending = true
        draft.disabled = apply.disabled = true
        display()
        try {
          await host.onSave(session.read())
          if (!signal.aborted) status.textContent = 'Saved'
        } catch (reason) {
          if (!signal.aborted) status.textContent = String(reason)
        } finally {
          if (!signal.aborted) {
            pending = draft.disabled = apply.disabled = false
            display()
          }
        }
        return
      }
      const link = document.createElement('a')
      link.download = 'artboard.html'
      link.href = URL.createObjectURL(
        new Blob([session.read()], { type: 'text/html;charset=utf-8' }),
      )
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 10000)
    })
    click(newBoard, () =>
      commit(
        '<div title="Board" style="position:relative;width:640px;height:480px;background-color:white"></div>',
      ),
    )
    click(add, () => {
      const before = session.read()
      const names = w.view.roots.map(label).filter(Boolean)
      let n = names.length + 1
      while (names.includes('Board ' + n)) n++
      const at = spot(w)
      session.apply(
        before,
        [
          insertAt(
            before.length,
            '<div title="Board ' +
              n +
              '" style="position:relative;width:640px;height:480px;background-color:white"' +
              (at ? ' x="' + digits(at.x) + '" y="' + digits(at.y) + '"' : '') +
              '></div>',
          ),
        ],
        [[w.view.roots.length]],
      )
      w.fit()
    })
    click(done, () => {
      if (host.onDone) return host.onDone()
      overview = !overview
      sourceMode = false
      display()
      if (overview) w.fit()
    })
    click(undo, session.undo)
    click(redo, session.redo)
    click(design, () => {
      sourceMode = false
      display()
    })
    click(source, () => {
      sourceMode = true
      display()
      draft.focus()
    })
    click(restore, reset)
    click(apply, () => commit(raw))
    let selection
    draft.addEventListener(
      'beforeinput',
      () => {
        selection = { start: draft.selectionStart, end: draft.selectionEnd }
      },
      { signal },
    )
    draft.addEventListener(
      'input',
      () => {
        const value = draft.value
        const previous = normalize(raw)
        const range = selection
        selection = undefined
        // A whole-field fill can change only one value. Diff it to retain
        // surrounding bytes. Otherwise repeated breaks need both boundaries.
        const anchored = range && (range.start > 0 || range.end < previous.length)
        const leftLimit = anchored ? Math.min(range.start, draft.selectionStart) : value.length
        const rightLimit = anchored ? previous.length - range.end : previous.length
        let left = 0,
          right = 0
        while (left < leftLimit && value[left] === previous[left]) left++
        while (
          right < rightLimit &&
          right < Math.min(value.length, previous.length) - left &&
          value.at(-1 - right) === previous.at(-1 - right)
        )
          right++

        // Each CRLF consumes two source units but one textarea unit.
        const offset = n => {
          let i = 0
          for (let j = 0; j < n; j++) i += raw.startsWith('\r\n', i) ? 2 : 1
          return i
        }
        const prefix = raw.slice(0, offset(left))
        const suffix = raw.slice(offset(previous.length - right))
        let inserted = value.slice(left, value.length - right)
        // Keep a retained CR separate from the next break. For deletion
        // between CR and LF, complete the suffix LF with an extra CR.
        if (prefix.endsWith('\r') && (inserted || suffix).startsWith('\n'))
          inserted = inserted.length > 1 || suffix.startsWith('\n') ? '\r' + inserted : '\r'
        raw = prefix + inserted + suffix
        if (value === normalize(session.read())) raw = session.read()
        invalid = false
        status.textContent = 'Draft · apply to validate'
        display()
      },
      { signal },
    )
    const cleanups = [
      w.dispose,
      mountViewport(shell, session),
      session.onChange(reset),
      mountLayers(shell, session),
    ]
    reset()
    for (const mount of features) cleanups.push(mount(shell, session))
    return () => {
      for (const cleanup of cleanups.reverse()) cleanup()
      controller.abort()
      shell.remove()
    }
  }

  /* ── main ── */

  // The design of the first start stands in index.html, as text the browser does not run.
  // A page without one starts the editor itself, with a design and a host of its own.
  const example = document.getElementById('example')
  if (example) mountEditor(document.querySelector('main'), createSession(example.textContent.trimStart()))
  else window.plain = { createSession, mountEditor }
})()
