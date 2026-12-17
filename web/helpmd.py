"""Turns web/help/<lang>.md into HTML for the in-app help and help.html.
A tiny markdown subset: # h1, ## h2, ### h3, paragraphs, - and 1. lists, **bold**, *italic*, [text](url),
and "?? question" followed by its answer lines, which becomes a <details> block."""
import html, re, os, glob

def inline(t):
    t = html.escape(t, quote=False)
    t = re.sub(r"\[([^\]]+)\]\((https?://[^)\s]+)\)", r'<a href="\2" target="_blank" rel="noopener">\1</a>', t)
    t = re.sub(r"\[([^\]]+)\]\((mailto:[^)\s]+)\)", r'<a href="\2">\1</a>', t)
    t = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", t)
    t = re.sub(r"(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])", r"<em>\1</em>", t)
    return t

def slug(t):
    return re.sub(r"[^a-z0-9]+", "-", t.lower()).strip("-")

def convert(md):
    out, para, lst, qa = [], [], None, None
    def flush():
        nonlocal para, lst, qa
        if para: out.append("<p>" + inline(" ".join(para)) + "</p>"); para = []
        if lst: out.append(f"<{lst[0]}>" + "".join(f"<li>{inline(i)}</li>" for i in lst[1]) + f"</{lst[0]}>"); lst = None
        if qa: out.append('<details class="faq"><summary>' + inline(qa[0]) + "</summary>" + "".join(f"<p>{inline(a)}</p>" for a in qa[1]) + "</details>"); qa = None
    for line in md.splitlines():
        s = line.rstrip()
        if not s.strip(): flush(); continue
        m = re.match(r"^(#{1,3}) (.+)", s)
        if m:
            flush(); n = len(m.group(1)); out.append(f'<h{n + 1} id="h-{slug(m.group(2))}">{inline(m.group(2))}</h{n + 1}>'); continue
        if s.startswith("?? "): flush(); qa = (s[3:], []); continue
        if qa is not None: qa[1].append(s.strip()); continue
        m = re.match(r"^(- |\d+\. )(.+)", s)
        if m:
            kind = "ul" if m.group(1) == "- " else "ol"
            if para: flush()
            if lst and lst[0] != kind: flush()
            if not lst: lst = (kind, [])
            lst[1].append(m.group(2)); continue
        if lst: flush()
        para.append(s.strip())
    flush()
    # a short table of contents under the title, linking to the main sections
    toc = [(m.group(1), m.group(2)) for m in (re.match(r'<h3 id="([^"]+)">(.*)</h3>', x) for x in out) if m]
    if toc and out and out[0].startswith("<h2"):
        out.insert(1, '<nav class="toc">' + " · ".join(f'<a href="#{i}">{t}</a>' for i, t in toc) + "</nav>")
    return "\n".join(out)

def build(help_dir):
    res = {}
    for f in sorted(glob.glob(os.path.join(help_dir, "*.md"))):
        res[os.path.basename(f)[:-3]] = convert(open(f, encoding="utf-8").read())
    return res
