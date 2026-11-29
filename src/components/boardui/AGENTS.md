# BoardUI source integration

- Source is pinned in `upstream.json`. Preserve source/license headers and update
  the precise adaptation notes when changing vendored behavior.
- `styles/theme.css`, `styles/typography.css` and `styles/globals.css` are original
  upstream resources. Do not hand-edit or replace their colors/type scale.
- `styles/scoped.generated.css` is generated. Change the integration compiler or
  component classes, then run `npm run harness:styles`; never patch the output.
- Keep semantic tokens, composite typography, original `cx`, React Aria
  collection primitives, focus states and component geometry. Read the actual
  component implementation before extending it.
- Overlays stay in BoardUIProvider's ordinary portal container. Do not add an
  OverlayProvider, transform, containment or stacking context to the scope root.
- The host's root font is 18px. The compiler pins BoardUI declaration lengths to
  its original 16px basis. Do not change the host root or shrink the whole UI.
- Demo catalog, starter routes, fake save/upload behavior, demo data and paid
  template source are not business implementations. New dependencies/assets
  need their actual license retained; the dependency set is not all MIT.
- Keep one active code author for this change stream; parallel agents review
  and report findings. Follow the repository's orchestration baseline.

See `docs/boardui-source-review.md` and `docs/harness-workspace.md` for the source
review, business integration and exact validation commands.
