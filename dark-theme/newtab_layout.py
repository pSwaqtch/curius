"""Apply guarded, repeatable layout changes to a pristine-derived Curius new-tab chunk (Curius 0.3.2)."""

ROOT_ANCHOR = "return(0,K.jsxs)(jl,{children:[(0,K.jsx)(Al,"
ROOT_REPLACEMENT = "return(0,K.jsxs)(jl,{className:`curius-native-center`,children:[(0,K.jsx)(Al,"
HALF_WIDTH = "calc(min(90vw, 750px)/2)"
RESPONSIVE_HALF_WIDTH = "calc(50% - 1px)"
RECENT_ROW = "u?(0,K.jsxs)(W,{children:[(0,K.jsx)(Ke,{style:{width:v?"
RESPONSIVE_RECENT_ROW = "u?(0,K.jsxs)(W,{className:`curius-native-feed`,style:{width:`100%`},children:[(0,K.jsx)(Ke,{style:{width:v?"
RECENT_COMPONENT_START = "(0,K.jsx)(ts,{userId:t,width:`100%`"
RECENT_COMPONENT_END = "setLoading:h,children:!b&&(0,K.jsx)(`div`,{})})"
RECENT_SLOT = "(0,K.jsx)(`div`,{className:`curius-recents-slot`})"
THEME_ANCHOR = "(0,K.jsx)(Ao,{user:e,isExtension:!0,...t}),(Mo.isChrome"
THEME_REPLACEMENT = "(0,K.jsx)(Ao,{user:e,isExtension:!0,...t}),(0,K.jsx)(`span`,{className:`curius-theme-slot`}),(Mo.isChrome"


def patch_newtab(source: str) -> str:
    """Patch the known upstream version, or reject drift before producing a broken UI."""
    patches = [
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
    return source[:start] + RECENT_SLOT + source[end + len(RECENT_COMPONENT_END):]
