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
RESPONSIVE_RECENT_ROW = 'm?o.a.createElement(Vi.b,{style:{width:"100%"}},o.a.createElement(Vi.a'


def patch_newtab(source: str) -> str:
    """Patch the known upstream version, or reject drift before producing a broken UI."""
    recent = RECENT_ANCHOR.replace(
        "0,4)", f"0,{RECENT_LINK_LIMIT})"
    )
    patches = [
        (RECENT_ANCHOR, recent),
        (ROOT_ANCHOR, ROOT_REPLACEMENT),
        (RECENT_ROW, RESPONSIVE_RECENT_ROW),
    ]
    for original, replacement in patches:
        if source.count(replacement) == 1 and original not in source:
            continue
        if source.count(original) != 1:
            raise ValueError(f"Curius new-tab bundle changed: expected exactly one {original!r}")
        source = source.replace(original, replacement, 1)
    source = source.replace(HALF_WIDTH, RESPONSIVE_HALF_WIDTH)
    return source
