import re,sys
src=open('src/styles/tokens.css').read()

def block(start_pat, end=None):
    i=src.index(start_pat)
    j=src.index('}', i)
    return src[i:j]

def parse(txt):
    return {m.group(1):m.group(2) for m in re.finditer(r'(--uk-[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{3,8})', txt)}

# light = first :root block; dark = the prefers-color-scheme block
light=parse(src[:src.index('prefers-color-scheme')])
dark=dict(light); dark.update(parse(src[src.index('prefers-color-scheme'):]))

def lin(c):
    c=c/255
    return c/12.92 if c<=0.04045 else ((c+0.055)/1.055)**2.4
def lum(h):
    h=h.lstrip('#')
    if len(h)==3: h=''.join(ch*2 for ch in h)
    r,g,b=(int(h[i:i+2],16) for i in (0,2,4))
    return 0.2126*lin(r)+0.7152*lin(g)+0.0722*lin(b)
def ratio(a,b):
    la,lb=lum(a),lum(b)
    hi,lo=max(la,lb),min(la,lb)
    return (hi+0.05)/(lo+0.05)

PAIRS=[
 # Body text and other content: WCAG 2.2 SC 1.4.3 wants 4.5:1.
 ('ink','surface','body'),('ink','bg','body'),('ink','surface-sunken','body'),
 ('ink-muted','surface','body'),('ink-muted','bg','body'),
 ('ink-subtle','surface','body'),('ink-subtle','bg','body'),
 ('brass-ink','surface','body'),('brass-ink','bg','body'),
 ('clay-ink','surface','body'),
 ('forest-ink','surface','body'),('forest-ink','bg','body'),
 ('on-dark','forest','body'),('on-dark-muted','forest','body'),
 ('on-dark-accent','forest','body'),('on-brass','brass','body'),
 # Non-text that carries meaning: SC 1.4.11 wants 3:1.
 ('brass','surface','ui'),('brass','bg','ui'),
 ('line-control','surface','ui'),('line-control','bg','ui'),
]

# Deliberately absent, so this script stops reporting settled questions:
#   forest on surface      — background only in the dark theme (2.75:1);
#                            forest-ink is the foreground form. See A11Y-2.
#   ink-inverse on forest  — --uk-ink-inverse has zero uses in the codebase and
#                            flips with the theme, so the pairing never occurs.
#   line / line-strong     — dividers and container edges, which 1.4.11 does
#                            not cover. Control boundaries use line-control.
for name,toks in (('LIGHT',light),('DARK',dark)):
    print(f'\n=== {name} ===')
    print(f'{"pair":44} {"ratio":>7}  need  verdict')
    for fg,bg,kind in PAIRS:
        f,b='--uk-'+fg,'--uk-'+bg
        if f not in toks or b not in toks: continue
        r=ratio(toks[f],toks[b])
        need=4.5 if kind=='body' else 3.0
        ok='PASS' if r>=need else '*** FAIL ***'
        print(f'{fg+" on "+bg:44} {r:6.2f}:1  {need:4.1f}  {ok}')
