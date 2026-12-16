// The calculation report. A static template: everything of the project comes in /data.json, as data, and is shown as
// text; what each kind of block, header field or formula looks like is decided here, by registries, never written by
// the application. Figures and the logo are files beside the data.

#let data = json("/data.json")
#let page-data = data.page
#let accent = rgb(page-data.accent)
#let table-color = rgb(page-data.tableColor)
#let tints = (header: rgb(data.tints.header), stripe: rgb(data.tints.stripe), line: rgb(data.tints.line))
#let fonts(role) = (page-data.fonts.at(role).family, "Libertinus Serif")
#let size(role) = page-data.fonts.at(role).size * 1pt
#let logo(height) = if data.logo != none { image(data.logo, height: height) }
#let verdicts = (
  "Cumple": cell => text(fill: rgb("#1b6e35"), cell),
  "OK": cell => text(fill: rgb("#1b6e35"), cell),
  "No cumple": cell => text(fill: rgb("#b42318"), weight: "bold", cell),
)
#let verdict(cell) = verdicts.at(cell, default: cell => cell)(cell)

// The fields a slot of the header or the footer can take, each filled where the page is written.
// The chapter of the page: the one that starts on it, else the last one before it.
#let chapter-here() = context {
  let starting = query(heading.where(level: 1)).filter(found => found.location().page() == here().page())
  let found = if starting.len() > 0 { starting } else { query(selector(heading.where(level: 1)).before(here())) }
  if found.len() > 0 { (if starting.len() > 0 { found.first() } else { found.last() }).body }
}
#let fields = (
  proyecto: () => data.project,
  propietario: () => data.authorship.at("owner", default: ""),
  ubicacion: () => data.authorship.at("location", default: ""),
  responsable: () => data.authorship.at("engineer", default: ""),
  fecha: () => data.date,
  capitulo: chapter-here,
  pagina: () => context counter(page).display(),
  paginas: () => context counter(page).final().first(),
  logo: () => box(baseline: 20%, logo(0.6cm)),
)
#let slot(tokens) = for token in tokens { if "field" in token { fields.at(token.field)() } else { token.text } }
#let band(band) = grid(columns: (1fr, auto, 1fr), column-gutter: 8pt, align: (left + horizon, center + horizon, right + horizon),
  slot(band.left), slot(band.center), slot(band.right))

// The formulas the provisions quote, by name.
#let formulas = (
  thickness: $t >= h / 20$,
  axial: $sigma_m = P_m / (L t) <= 0.2 f'_m [1 - (h / (35 t))^2] <= 0.15 f'_m$,
  density: $(sum L t) / A_p >= (Z U S N) / 56$,
  cracking: $V_e <= 0.55 V_m$,
  diagonal: $1/3 <= alpha = (V_e L) / M_e <= 1$,
  building: $sum V_(m i) >= V_(E i)$,
  severe: $V_(u i) = V_(e i) V_(m 1) / V_(e 1) quad M_(u i) = M_(e i) V_(m 1) / V_(e 1)$,
  weight: $P = P_D + k P_L$,
  period: $T = h_n / C_T$,
  base-shear: $V = (Z U C S) / R P$,
  drift: $Delta_i = 0.75 R Delta_e "(regular)" quad Delta_i = 0.85 R Delta_e "(irregular)" quad Delta_i / h_i <= (Delta / h)_"máx"$,
)

// An expression of a procedure, from its tree: each kind of node drawn as mathematics.
#let node(n) = {
  let kind = n.kind
  if kind == "number" { n.text }
  else if kind == "word" { math.upright(n.text) }
  else if kind == "symbol" {
    math.attach(math.italic(n.base), b: n.at("sub", default: none), t: if n.at("prime", default: false) { sym.prime } else { none })
  }
  else if kind == "add" { $#node(n.left) #if n.operator == "+" { $+$ } else { $-$ } #node(n.right)$ }
  else if kind == "times" { $#node(n.left) times #node(n.right)$ }
  else if kind == "juxtapose" { $#node(n.left) #node(n.right)$ }
  else if kind == "fraction" { math.frac(node(n.over), node(n.under)) }
  else if kind == "power" { math.attach(node(n.base), t: n.exponent) }
  else if kind == "group" { math.lr($(#node(n.inner))$) }
  else if kind == "call" { $#math.op(n.name) #math.lr($[#n.args.map(node).join($, $)]$)$ }
  else if kind == "sum" { $sum #node(n.inner)$ }
}
#let equation(e) = math.equation(block: true, if "numeric" in e and e.at("split", default: false) {
  $#node(e.lhs) &= #node(e.symbolic) \ &= #node(e.numeric) \ &= bold(#e.result)$
} else if "numeric" in e {
  $#node(e.lhs) &= #node(e.symbolic) \ &= #node(e.numeric) = bold(#e.result)$
} else {
  $#node(e.lhs) &= #node(e.symbolic) = bold(#e.result)$
})

#set document(title: "Memoria de cálculo estructural " + data.project)
// No fill of its own: white where it prints or is viewed, and nothing drawn over the pages before it in the preview.
#set page(fill: none, paper: page-data.paper, margin: (left: page-data.margins.left * 1cm, right: page-data.margins.right * 1cm, top: page-data.margins.top * 1cm, bottom: page-data.margins.bottom * 1cm),
  header: context { if counter(page).get().first() > 1 {
    set text(size: 8pt, fill: luma(90))
    band(page-data.header)
    if page-data.rules { v(-4pt); line(length: 100%, stroke: 0.5pt + accent) }
  } },
  footer: context { if counter(page).get().first() > 1 {
    set text(size: 8pt, fill: luma(90))
    if page-data.rules { line(length: 100%, stroke: 0.5pt + accent); v(-4pt) }
    band(page-data.footer)
  } })
#set text(lang: "es", font: fonts("body"), size: size("body"))
#set par(justify: true)
#set heading(numbering: "1.1")
#show heading: set text(font: fonts("headings"), fill: accent)
#show heading.where(level: 1): set text(size: size("headings"))
#show heading.where(level: 2): set text(font: fonts("sections"), size: size("sections"))
#show heading.where(level: 3): set text(font: fonts("sections"), size: size("sections") * 0.88)
#show heading.where(level: 2): set block(above: 1.3em, below: 0.8em)
#show heading.where(level: 1): it => {
  counter(figure.where(kind: table)).update(0); counter(figure.where(kind: image)).update(0)
  pagebreak(weak: true); block(below: 10pt, { it; v(-6pt); line(length: 100%, stroke: 0.8pt + accent) })
}
// Tables and figures numbered by chapter, Tabla 8.2: the chapter each is in comes with it, so that the indexes say it too.
#let by-chapter(chapter) = (..n) => numbering("1.1", chapter, n.pos().last())
#show figure: set block(breakable: true)
#show figure.where(kind: table): set figure.caption(position: top)
// A caption kept on the page of what it names: never left alone at the foot of a page.
#show figure.caption: it => block(sticky: true, context [#text(size: 9.5pt, fill: accent, weight: "bold")[#it.supplement #it.counter.display(it.numbering):] #text(size: 9.5pt, it.body)])

// A table of results: compact, each column as wide as what it holds, its header repeated on each page, numbers to the
// right, headers over several columns where given, rows in blocks under a title; a verdict in its colour; a short one
// kept whole on its page.
#let data-table(b) = block(breakable: b.breakable, width: 100%, figure(kind: table, caption: b.caption, numbering: by-chapter(b.chapter), {
  set text(font: fonts("tables"), size: size("tables"))
  set par(justify: false)
  let groups = b.at("groups", default: ())
  let head = (x, y) => y < (if groups.len() > 0 { 2 } else { 1 })
  table(
    columns: b.headers.len(),
    align: (x, y) => if head(x, y) { center + horizon } else if b.numeric.at(x, default: false) { right + horizon } else { left + horizon },
    inset: (x: 5pt, y: 3.5pt),
    stroke: 0.5pt + tints.line,
    fill: (x, y) => if head(x, y) { tints.header } else if calc.even(y) { tints.stripe },
    table.header(
      ..groups.map(group => table.cell(colspan: group.span, text(fill: table-color, weight: "bold", group.title))),
      ..b.headers.map(cell => text(fill: table-color, weight: "bold", cell))),
    ..b.rows.map(row => if "title" in row {
      (table.cell(colspan: b.headers.len(), align: left, fill: tints.header, text(fill: table-color, weight: "bold", row.title)),)
    } else { row.cells.map(verdict) }).flatten(),
  )
}))

#let facts(b) = table(columns: (auto, 1fr), stroke: none, inset: (x: 4pt, y: 3pt), ..b.items.map(((name, value)) => (strong(name), value)).flatten())

#let provision(b) = block(fill: tints.stripe, stroke: (left: 2.5pt + accent), inset: (x: 10pt, y: 8pt), width: 100%, breakable: true, {
  text(fill: accent, weight: "bold", (b.code, b.clause).filter(part => part != "").join(" ") + [ #sym.dash.en #b.title])
  for item in b.before { par(item) }
  if "formula" in b { align(center, math.equation(block: true, formulas.at(b.formula))) }
  for item in b.after { par(item) }
})

// Each step named above its equation, which takes the whole width; a step whose expression could not be read, as text.
// A long one, the worked example of a design, goes on across pages; a short one is kept whole.
#let procedure(b) = block(breakable: b.steps.len() > 6, width: 100%, above: 12pt, {
  show math.equation.where(block: true): set align(left)
  text(fill: accent, weight: "bold", b.reference)
  for step in b.steps {
    block(above: 12pt, below: 6pt, sticky: true, text(weight: "bold", step.label))
    pad(left: 12pt, if "equation" in step { equation(step.equation) } else [#step.symbolic \ #step.numeric = #strong(step.result)])
  }
  // What it closes with: the demand against its limit, and the verdict in its colour.
  for check in b.at("checks", default: ()) {
    block(above: 10pt, below: 4pt, pad(left: 12pt, [#check.text #h(6pt) #sym.arrow.r #h(4pt) #strong(verdict(check.verdict))]))
  }
})

// A plan wide enough, or every plan when so set, on a page of its own turned sideways, the header and footer kept.
#let turned(b) = "aspect" in b and (page-data.plans == "landscape" or (page-data.plans == "auto" and b.aspect > 1.3))
#let report-figure(b) = if turned(b) {
  page(flipped: true, figure(image(b.file, width: 100%, height: 82%, fit: "contain"), caption: b.caption, numbering: by-chapter(b.chapter)))
} else { figure(image(b.file, width: b.width * 100%), caption: b.caption, numbering: by-chapter(b.chapter)) }
// Drawings in a grid, each named under it, one caption for them all: the caption kept on the page of the first row,
// the rows after it free to go on to the next pages.
#let gallery-row(b, items) = grid(columns: (1fr,) * b.columns, column-gutter: 10pt, row-gutter: 10pt,
  ..items.map(item => block(breakable: false, { image(item.file, width: 100%); align(center, text(size: 9pt, weight: "bold", item.label)) })))
#let gallery(b) = {
  block(breakable: false, figure(kind: image, caption: figure.caption(position: top, b.caption), numbering: by-chapter(b.chapter),
    gallery-row(b, b.items.slice(0, calc.min(b.columns, b.items.len())))))
  if b.items.len() > b.columns { v(4pt); gallery-row(b, b.items.slice(b.columns)) }
}

// The engineer who signs, under a line for the signature.
#let signature(b) = { v(64pt); align(right, block(width: 7.5cm, breakable: false, {
  line(length: 100%, stroke: 0.6pt); set align(center); set par(justify: false); for item in b.lines { item; linebreak() }
})) }

// What each kind of block of the body is drawn with.
#let blocks = (
  heading: b => heading(level: b.level, b.text),
  paragraph: b => par(b.text),
  facts: facts,
  table: data-table,
  provision: provision,
  procedure: procedure,
  figure: report-figure,
  gallery: gallery,
  signature: signature,
)

#page(numbering: none, header: none, footer: none, {
  align(center, logo(2.2cm))
  align(center + horizon)[
    #line(length: 60%, stroke: 1.2pt + accent)
    #v(6pt)
    #text(size: 22pt, weight: "bold", fill: accent)[Memoria de cálculo estructural]
    #v(8pt)
    #text(size: 16pt, data.project)
    #v(6pt)
    #line(length: 60%, stroke: 1.2pt + accent)
    #v(10pt)
    #for item in data.cover [#item \ ]
    #v(16pt)
    #for item in data.codes [#item \ ]
    #v(24pt)
    #for item in data.author [#item \ ]
    #v(8pt)
    #data.date
  ]
})

#outline(depth: 2)
// The figures and the tables, each listed where there is one.
#context { if query(figure.where(kind: image)).len() > 0 { outline(title: [Índice de figuras], target: figure.where(kind: image)) } }
#context { if query(figure.where(kind: table)).len() > 0 { outline(title: [Índice de tablas], target: figure.where(kind: table)) } }

#for b in data.body { blocks.at(b.kind)(b) }
