"""Verify theme tokenization preserves library calculations and is safe to repeat."""

import unittest

from theme_tokens import tokenize_css, tokenize_newtab


class ThemeTokenTests(unittest.TestCase):
    def test_css_colors_and_borders_use_semantic_tokens(self) -> None:
        source = "a{color:#e4e4e7;background-color:#25262b;border:1px solid #2c2d33;color:#17180f}"
        result = tokenize_css(source)
        self.assertIn("color:var(--c-text)", result)
        self.assertIn("background-color:var(--c-surface-2)", result)
        self.assertIn("border:1px solid var(--c-rule)", result)
        self.assertIn("color:#17180f", result)

    def test_custom_properties_and_library_color_tables_remain_literal(self) -> None:
        source = ':root{--c-text:#e4e4e7;}const common={black:"#000",white:"#fff"};const grey={100:"#2c2d33"};'
        self.assertEqual(tokenize_newtab(source), source)

    def test_native_style_props_palette_and_conditional_colors_switch_together(self) -> None:
        source = 'const style={color:"#e4e4e7",backgroundColor:"#25262b"};const palette={black:"#e4e4e7"};const selected=x?"#25262b":"transparent";'
        result = tokenize_newtab(source)
        self.assertIn('color:"var(--c-text)"', result)
        self.assertIn('backgroundColor:"var(--c-surface-2)"', result)
        self.assertIn('black:"var(--c-text)"', result)
        self.assertIn('x?"var(--c-surface-2)":"transparent"', result)

    def test_backtick_literals_from_newer_bundles_are_tokenized_without_overrunning(self) -> None:
        source = "const s={color:`rgba(0, 0, 0, 0.7)`,background:`#25262b`,x:`f(y)`};"
        result = tokenize_newtab(source)
        self.assertIn("color:`var(--c-text)`", result)
        self.assertIn("background:`var(--c-surface-2)`", result)
        self.assertIn("x:`f(y)`", result)

    def test_repeated_tokenization_is_idempotent(self) -> None:
        source = 'const style={color:"#e4e4e7"};a{background:#25262b;color:rgba(255,255,255,.5)}'
        result = tokenize_newtab(source)
        self.assertEqual(tokenize_newtab(result), result)


if __name__ == "__main__":
    unittest.main()
