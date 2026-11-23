"""Apply guarded, repeatable layout changes to a pristine-derived Curius new-tab bundle."""

RECENT_LINK_LIMIT = 10
RECENT_ANCHOR = "P=c||T?w:v()(w).call(w,0,4)"
ROOT_ANCHOR = "return o.a.createElement(ss,null,o.a.createElement(ls,null"
ROOT_REPLACEMENT = (
    'return o.a.createElement(ss,{className:"curius-native-center",'
    '"data-curius-user-id":a,"data-curius-user-link":i},o.a.createElement(ls,null'
)
HALF_WIDTH = "calc(min(90vw, 750px)/2)"
RESPONSIVE_HALF_WIDTH = "calc(50% - 1px)"
RECENT_ROW = "m?o.a.createElement(Vi.b,null,o.a.createElement(Vi.a"
RESPONSIVE_RECENT_ROW = 'm?o.a.createElement(Vi.b,{className:"curius-native-feed",style:{width:"100%"}},o.a.createElement(Vi.a'
RECENT_COMPONENT_START = 'o.a.createElement(Pa,{userId:a,width:"100%"'
RECENT_COMPONENT_END = 'setLoading:w},!C&&o.a.createElement("div",null))'
RECENT_SLOT = 'o.a.createElement("div",{className:"curius-recents-slot"})'
THEME_ANCHOR = 'o.a.createElement(qr,u()({user:t,isExtension:!0},n)),(Gr.isChrome'
THEME_REPLACEMENT = 'o.a.createElement(qr,u()({user:t,isExtension:!0},n)),o.a.createElement("span",{className:"curius-theme-slot"}),(Gr.isChrome'


def patch_newtab(source: str) -> str:
    """Patch the known upstream version, or reject drift before producing a broken UI."""
    recent = RECENT_ANCHOR.replace(
        "0,4)", f"0,{RECENT_LINK_LIMIT})"
    )
    patches = [
        (RECENT_ANCHOR, recent),
        (ROOT_ANCHOR, ROOT_REPLACEMENT),
        (RECENT_ROW, RESPONSIVE_RECENT_ROW),
        (THEME_ANCHOR, THEME_REPLACEMENT),
    ]
    for original, replacement in patches:
        if source.count(replacement) == 1 and original not in source:
            continue
        if source.count(original) != 1:
            raise ValueError(f"Curius new-tab bundle changed: expected exactly one {original!r}")
        source = source.replace(original, replacement, 1)
    source = source.replace(HALF_WIDTH, RESPONSIVE_HALF_WIDTH)
    if source.count(RECENT_SLOT) == 1 and RECENT_COMPONENT_START not in source:
        return source
    if source.count(RECENT_COMPONENT_START) != 1 or source.count(RECENT_COMPONENT_END) != 1:
        raise ValueError("Curius new-tab bundle changed: recent component anchors are missing or ambiguous")
    start = source.index(RECENT_COMPONENT_START)
    end = source.find(RECENT_COMPONENT_END, start)
    if end < start:
        raise ValueError("Curius new-tab bundle changed: recent component anchors are out of order")
    source = source[:start] + RECENT_SLOT + source[end + len(RECENT_COMPONENT_END):]
    return source
