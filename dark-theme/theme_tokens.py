"""Turn native presentation colors into CSS tokens without changing application behavior."""

import re

COLORS = {
    "#e4e4e7": "--c-text", "#b4b4bc": "--c-text-2", "#8b8b93": "--c-muted",
    "#6b6b73": "--c-faint", "#212226": "--c-surface", "#25262b": "--c-surface-2",
    "#2c2d33": "--c-surface-3", "#34353b": "--c-border", "#43444c": "--c-border-strong",
    "#3a3b42": "--c-scrollbar", "#2c2d31": "--c-rule", "#2c2c31": "--c-rule", "#333337": "--c-border",
    "#414146": "--c-scrollbar", "#303034": "--c-surface-3", "#606067": "--c-border-strong",
    "#c3c3ca": "--c-text-2", "#8c811b": "--c-accent", "#e6cf00": "--c-accent",
    "#6ea8fe": "--c-link", "#93b8ef": "--c-link", "#8fbcff": "--c-link-hover",
    "#ffffff": "--c-text-hover", "#fff": "--c-text-hover", "#000": "--c-text", "#000000": "--c-text",
    "rgb(33,37,41)": "--c-text", "rgba(0,0,0,0.7)": "--c-text",
    "rgba(0,0,0,0.6)": "--c-text-2", "rgba(0,0,0,0.54)": "--c-text-2",
    "rgba(0,0,0,0.5)": "--c-muted", "rgba(0,0,0,0.38)": "--c-muted",
    "rgba(255,255,255,.5)": "--c-muted", "rgba(255,255,255,0.5)": "--c-muted",
    "rgba(255,255,255,.75)": "--c-text-2", "rgba(255,255,255,0.75)": "--c-text-2",
    "rgba(240,230,0,0.85)": "--c-highlight", "rgba(240,230,0,1)": "--c-highlight-hover",
    "grey": "--c-muted", "gray": "--c-muted", "lightgrey": "--c-border", "black": "--c-text",
}
COLOR_VALUE = r"(?:\#[0-9a-fA-F]{3,8}|rgba?\([^)]*\)|white|black|grey|gray|lightgrey)"
CSS_COLOR = re.compile(
    r"(?P<property>(?<![\w-])(?:color|background(?:-color)?|fill|stroke|border(?:-[\w-]+)?|outline(?:-[\w-]+)?))"
    r"(?P<separator>:\s*)(?P<prefix>(?:[\d.]+(?:px|em|rem)\s+)?(?:(?:solid|dashed)\s+)?)"
    rf"(?P<color>{COLOR_VALUE})(?![\w-])"
)
JS_COLOR = re.compile(
    r"(?P<property>\b(?:color|background|backgroundColor|borderColor|black|paleBlue|lightBlue|borderGrey|palePurple|paleYellow|selfHighlightColor))"
    r"(?P<separator>:\s*)(?P<quote>[\"'`])(?P<color>\#[0-9a-fA-F]{3,8}|rgba?\([^\"'`]*\)|white|black|grey|linear-gradient\([^\"'`]*\))(?P=quote)"
)
CONDITIONAL_COLOR = re.compile(
    r"(?P<prefix>\?)(?P<quote>[\"'`])(?P<color>\#(?:e4e4e7|b4b4bc|8b8b93|212226|25262b|2c2d33))(?P=quote)"
)
CONDITIONAL_PAIR = re.compile(
    r"\?(?P<quote>[\"'`])(?P<color>\#(?:e4e4e7|b4b4bc|8b8b93|212226|25262b|2c2d33))(?P=quote)"
    r"(?P<separator>\s*:\s*)(?P<other_quote>[\"'`])(?P<other>\#[0-9a-fA-F]{3,8}|transparent|black|white|grey)(?P=other_quote)"
)


def color_token(value: str, property_name: str) -> str:
    """Return a semantic CSS color reference, preserving colors outside the native palette."""
    normalized = re.sub(r"\s+", "", value).lower()
    if property_name == "black" and normalized in ("#000", "#000000"):
        return value
    if normalized.startswith("linear-gradient(rgba(26,27,30,"):
        return "var(--c-header-gradient)"
    if normalized in ("white", "#fff", "#ffffff") and property_name.startswith("background"):
        return "var(--c-surface)"
    if normalized == "white":
        return value
    token = COLORS.get(normalized)
    if token and ("border" in property_name or "outline" in property_name) and normalized == "#2c2d33":
        token = "--c-rule"
    return f"var({token})" if token else value


def tokenize_css(source: str) -> str:
    """Tokenize CSS declarations, retaining custom-property definitions and accent ink."""
    def replace(match: re.Match[str]) -> str:
        return (
            match["property"] + match["separator"] + match["prefix"]
            + color_token(match["color"], match["property"])
        )
    return CSS_COLOR.sub(replace, source)


def tokenize_newtab(source: str) -> str:
    """Tokenize native CSS and presentation props while leaving library color tables intact."""
    source = tokenize_css(source)

    def replace_property(match: re.Match[str]) -> str:
        value = color_token(match["color"], match["property"])
        return match["property"] + match["separator"] + match["quote"] + value + match["quote"]

    def replace_conditional(match: re.Match[str]) -> str:
        value = color_token(match["color"], "color")
        return match["prefix"] + match["quote"] + value + match["quote"]

    def replace_pair(match: re.Match[str]) -> str:
        return (
            "?" + match["quote"] + color_token(match["color"], "color") + match["quote"]
            + match["separator"] + match["other_quote"]
            + color_token(match["other"], "color") + match["other_quote"]
        )

    source = CONDITIONAL_PAIR.sub(replace_pair, JS_COLOR.sub(replace_property, source))
    return CONDITIONAL_COLOR.sub(replace_conditional, source)
