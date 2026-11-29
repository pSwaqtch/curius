# Packaged extension fonts

Copied from the already locked frontend Fontsource packages. These faces use no `local()` fallback or remote font service.

- `@fontsource/source-sans-pro@5.3.0`: 400, 600, 700. Licence: `source-sans-pro-LICENSE`.
- `@fontsource/lora@5.3.0`: 400, 600. Licence: `lora-LICENSE`.
- `@fontsource/nunito@5.3.0`: 400. Licence: `nunito-LICENSE`.
- `@fontsource/eb-garamond@5.3.0`: 400, 400-italic, 700. Licence: `eb-garamond-LICENSE`.
- `@fontsource/ibm-plex-mono@5.3.0`: 400. Licence: `ibm-plex-mono-LICENSE`.
- `@fontsource/inconsolata@5.3.0`: 300, 400, 500, 600, 700. Licence: `inconsolata-LICENSE`.

`SHA256SUMS` pins each WOFF2 file. `src/lib/font-faces.json` retains the upstream Unicode ranges. The `Curius ` family prefix prevents host pages from replacing these faces.
