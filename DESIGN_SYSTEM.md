# design system reference — navidrome client

Reference sheet for tokens, typography, component patterns, and visual hierarchy used in `navidrome_client`. Built on **material 3 expressive** (`react-native-paper` v5 + `@pchmn/expo-material3-theme`), with external reference links and a `react-native-paper` ↔ native Compose parity table in [§12](#12-reference--rnp--native-parity).

---

## aesthetic identity: "grooved"

- **name**: **"grooved"** — vinyl grooves, analog warmth, and tactile precision.
- **character**: clear geometric structure, generous breathing room, and strong primary accents. Base hue is **dynamic** (see [§5](#5-color-roles--dynamic-theming)); warmth comes from how tonal roles are assigned rather than a fixed palette.
- **tone**: **warm utilitarian** — personal, calm, and curated rather than clinical or enterprise.
- **foundation**: **material 3 expressive** — dynamic color, physics-based motion, and expressive components where supported by the library.

---

## 1. conventions at a glance

- **material 3 expressive baseline**: layouts, color roles, and elevation tiers are built on `react-native-paper` v5 and `@pchmn/expo-material3-theme`.
- **lowercase copy**: app-authored, user-facing UI text (headings, labels, placeholders, hints, error banners) is lowercase. API responses and user-entered text keep their original casing.
- **spacing tokens**: padding, margins, and gaps come from `utils/spacing.ts` rather than percentages or ad-hoc numbers.
- **primary cta budget**: at most one `mode="contained"` button per viewport.
- **contained section headers**: card and section titles sit inside their `<Surface>` container rather than floating above it.
- **dynamic color roles**: no hardcoded hues; the seed color comes from the device/user theme. Role assignments are summarized in [§5](#5-color-roles--dynamic-theming).

---

## 2. spacing tokens (`utils/spacing.ts`)

8dp-based Material 3 spacing grid:

| token         | value  | typical usage                                                   |
| ------------- | ------ | --------------------------------------------------------------- |
| `spacing.xs`  | `4dp`  | badge padding, tight title-to-subtitle spacing, icon-to-text    |
| `spacing.sm`  | `8dp`  | list item internal gap, inline button spacing                   |
| `spacing.md`  | `16dp` | screen horizontal padding, card padding, form gaps              |
| `spacing.lg`  | `24dp` | vertical separation between distinct cards/sections             |
| `spacing.xl`  | `32dp` | large layout groupings on tablet / wide viewports               |
| `spacing.xxl` | `48dp` | minimum touch target floor (`48×48dp`) and hero spacing         |

```typescript
import { spacing } from "@/utils/spacing";

scrollContent: {
  paddingHorizontal: spacing.md,
  paddingVertical: spacing.lg,
  gap: spacing.lg,
}
```

---

## 3. shape scale & shape morphing

Material 3 corner radius scale:

| token         | radius      |
| ------------- | ----------- |
| `none`        | `0dp`       |
| `extra-small` | `4dp`       |
| `small`       | `8dp`       |
| `medium`      | `12dp`      |
| `large`       | `16dp`      |
| `extra-large` | `28dp`      |
| `full`        | pill/circle |

- **card border radius**: `16dp` (`large`)
- **card padding**: `spacing.md` (`16dp`) uniform on all sides
- **internal spacing**: `spacing.sm + spacing.xs` (`12dp`) or `spacing.md` (`16dp`)

Material 3 Expressive's expanded shape library (~35 shapes with animated morphing) is Compose-only (`androidx.compose.material3` 1.4.0-alpha14+) and has no `react-native-paper` equivalent. For a hero moment that genuinely warrants it (such as a play/pause FAB), it can be implemented as a small Kotlin native module via Expo Modules (following the pattern in `modules/audio-playback`) rather than approximated in JS.

---

## 4. typography hierarchy

Uses `react-native-paper` `<Text variant="...">` to inherit Material 3 type scales without manual `fontSize` overrides.

| variant         | role                        | typical color                   | examples                           |
| --------------- | --------------------------- | ------------------------------- | ---------------------------------- |
| `titleLarge`    | page header                 | `theme.colors.onSurface`        | `home`, `settings`, app title      |
| `headlineSmall` | hero moment / metric values | `theme.colors.onSurface`        | home greeting, `142` (songs count) |
| `titleMedium`   | card / section header       | `theme.colors.onSurface`        | `connection`, `actions`, `data`    |
| `titleSmall`    | card subtitle / subheader   | `theme.colors.onSurfaceVariant` | app subtitle below branding        |
| `bodyMedium`    | general body / description  | `theme.colors.onSurfaceVariant` | explainer text, status text        |
| `bodySmall`     | secondary status / metadata | `theme.colors.onSurfaceVariant` | sync cache timestamp, server url   |
| `labelLarge`    | field key in key-value row  | `theme.colors.onSurfaceVariant` | `username`, `server`, `version`    |

- Page headers use `titleLarge`; headline sizes are reserved for hero moments (home greeting, empty-state captions, key counts).
- Material 3 Expressive's "emphasized" variable-font variants are not yet exposed in `react-native-paper` v5; when emphasis is needed without changing scale, `fontWeight` is adjusted directly.

---

## 5. color roles & dynamic theming

The tonal palette is generated dynamically from the device/user seed color via `@pchmn/expo-material3-theme`:

| role pair                                                | usage                                                                                                              |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `primary` / `onPrimary`                                  | highest-emphasis actions only (contained buttons, FAB), capped at one primary CTA per screen                       |
| `primaryContainer` / `onPrimaryContainer`                | tonal/secondary-emphasis surfaces — contained-tonal buttons, selected chips                                        |
| `secondary` / `secondaryContainer`                       | supporting UI — chips, low-emphasis selection                                                                      |
| `tertiary` / `tertiaryContainer`                         | **"grooved" accent role** — now-playing highlight, active track indicator, cache-progress fill                     |
| `surface` + `surfaceContainer*` tiers (lowest → highest) | tonal depth without shadow; concentric tonal layers provide visual separation matching the "grooved" theme         |
| `outline` / `outlineVariant`                             | borders, dividers                                                                                                  |
| `error` / `errorContainer`                               | destructive actions, validation                                                                                    |

---

## 6. surfaces & cards

- **default (filled card)**: flat, `elevation={0}`, background `surfaceContainerHighest`. Used for `home`, `settings`, `aboutCard`, and standard content blocks.
- **exception (elevated card)**: `elevation={1}` with shadow. Reserved for surfaces lifting over busy or scrolling content (e.g., cards overlapping album artwork).
- **border radius**: `16dp` (`large`, see [§3](#3-shape-scale--shape-morphing))
- **padding**: `spacing.md` (`16dp`) uniform on all sides
- **header placement**: `<Text variant="titleMedium">` sits as the first child inside `<Surface>`

In dark mode, higher tonal elevation renders progressively *lighter* rather than relying on shadows. `@pchmn/expo-material3-theme` generates the `surfaceContainer` tonal steps automatically; verify on-device with a dark wallpaper when tuning surface contrast.

```tsx
<Surface elevation={0} style={styles.sectionCard}>
  <Text variant="titleMedium">section title</Text>
  {/* card content */}
</Surface>
```

---

## 7. state layers

Material 3 uses a translucent overlay of the content's own `on*` color for interaction states rather than a generic gray highlight:

| state   | opacity | applicability in this app                         |
| ------- | ------- | ------------------------------------------------- |
| hover   | `8%`    | minimal on touch-only Android                     |
| focus   | `10%`   | keyboard / D-pad / TV-remote navigation           |
| pressed | `10%`   | primary touch feedback across interactive items   |
| dragged | `16%`   | drag-to-reorder (e.g., playlist reordering)       |

`react-native-paper`'s `Pressable`-backed components (`Button`, `Card`, `List.Item`) provide Android ripple effects close to this out of the box.

---

## 8. motion

- **primary model**: physics-based springs (`react-native-reanimated` `withSpring`) rather than fixed duration/easing curves.
- **two qualitative schemes**:
  - **expressive** (lower damping, subtle overshoot) — mini-player expanding to full player, cache-complete confirmations, queue reordering.
  - **standard** (higher damping, near-critical) — tab switches, list scrolling, opening settings.
- **screen transitions**:
  - **shared axis** (X/Y/Z) for directional stack navigation (`home → album → song`).
  - **container transform** for element-to-screen morphs (mini-player ↔ full player, album thumbnail ↔ expanded art viewer).

Motion lives at the app layer since `react-native-paper` does not define transition physics.

---

## 9. button hierarchy & semantic roles

| variant                 | mode                       | usage context                                                    | convention                                                                                                      |
| ----------------------- | -------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| **primary cta**         | `contained`                | decisive primary action                                          | max **1** per visible screen section (e.g., `connect`, `login`)                                                 |
| **prominent secondary** | `contained-tonal`          | secondary action with prominence without competing with the CTA  | complementary actions like `try demo`, `play test sound`                                                        |
| **standard secondary**  | `outlined`                 | utility, configuration, or alternative paths                     | `import profile`, `sync`, `force sync`, `export profile`                                                        |
| **subtle / inline**     | `text`                     | reversible steps, dismiss, cancel                                | `change server url`, `cancel`                                                                                   |
| **destructive action**  | `outlined` + `error` color | teardown, cache clear, sign out                                  | `mode="outlined"` with `textColor={theme.colors.error}` and matching border; contained error is for dialogs only |

Expressive-only controls (split buttons, button groups, toggle button groups) are not in `react-native-paper` v5; see [§12](#12-reference--rnp--native-parity).

---

## 10. navigation & app bars

- Sub-screens use `<Appbar.Header>` rather than custom back rows:

```tsx
<Appbar.Header>
  <Appbar.BackAction
    onPress={() => router.back()}
    accessibilityLabel="go back"
  />
  <Appbar.Content title="learn more" />
</Appbar.Header>
```

- Minimum touch target floor is **48×48dp** across custom touchable areas and buttons.
- Material 3 Expressive's `DockedToolbar` / `FloatingToolbar` are Compose-only; `react-native-paper`'s `Appbar` covers current navigation needs.

---

## 11. forms & inputs

- Text inputs use `mode="outlined"`.
- Fields pair contextual leading icons (`server`, `account`, `lock`) with trailing actions (`close-circle-outline` to clear, `content-paste` to paste, `eye` / `eye-off` for password visibility).
- Primary actions stay disabled until required fields validate; loading states use the button's `loading` prop rather than custom overlay spinners.
- Multi-stage flows use progressive disclosure (e.g., server ping validation before showing credentials).

---

## 12. reference & rnp ↔ native parity

**external references**:

- [m3.material.io](https://m3.material.io) — Material 3 spec (color, type, shape, motion, component anatomy).
- [`androidx.compose.material3` package reference](https://developer.android.com/reference/kotlin/androidx/compose/material3/package-summary) — current Kotlin/Compose component reference.
- [material-3-expressive-catalog](https://github.com/meticha/material-3-expressive-catalog) — reference demo app with source code.

**`react-native-paper` v5 ↔ native Compose (M3 Expressive) parity**:

| component                              | react-native-paper v5 |                        native compose (m3 expressive)                        | notes                                                                                    |
| -------------------------------------- | :-------------------: | :--------------------------------------------------------------------------: | ---------------------------------------------------------------------------------------- |
| button (contained/outlined/tonal/text) |          ✅           |                                      ✅                                      | parity                                                                                   |
| card (filled/elevated/outlined)        | ✅ (`elevation` prop) |                                      ✅                                      | parity — defaults overridden to filled ([§6](#6-surfaces--cards))                        |
| text input (outlined)                  |          ✅           |                                      ✅                                      | parity                                                                                   |
| app bar / toolbar                      | ✅ (`Appbar.Header`)  |                 ~ (`DockedToolbar` replaces `BottomAppBar`)                  | RNP follows the pre-expressive app bar pattern; floating/docked toolbars are native-only |
| FAB                                    |          ✅           |                                ✅ + FAB menu                                 | plain FAB has parity; FAB menu is native-only                                            |
| loading indicator                      |  ✅ (basic spinner)   |             ✅ `LoadingIndicator` / `ContainedLoadingIndicator`              | native version has morphing-polygon shapes; RNP uses a standard spinner                  |
| split button                           |          ❌           |                            ✅ `SplitButtonLayout`                            | native-only — requires a custom Kotlin module                                            |
| button group                           |          ❌           |                               ✅ `ButtonGroup`                               | native-only                                                                              |
| floating/docked toolbar                |          ❌           | ✅ `VerticalFloatingToolbar` / `HorizontalFloatingToolbar` / `DockedToolbar` | native-only                                                                              |
| shape morphing                         |          ❌           |               ✅ (built into buttons, FAB, loading indicator)                | native-only ([§3](#3-shape-scale--shape-morphing))                                       |

Native-only expressive components are candidates for custom Kotlin Expo Modules (following `modules/audio-playback`) where player-app impact justifies it (e.g., `LoadingIndicator` or a contextual floating toolbar for multi-select).
