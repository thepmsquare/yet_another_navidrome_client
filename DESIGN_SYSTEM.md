# Design System

How this app relates to Material Design, where it is implemented, and how deviations are recorded.

## 1. Authority

Google's Material guidance is the single design authority for this project. This document does not replace or reinterpret it, and no rule in this document overrides Material guidance.

## 2. Reference links

- [Material Design 3](https://m3.material.io/) — components, layout, color, typography, shape, motion.
- [Material grids and spacing](https://m3.material.io/foundations/layout/grids-spacing/density) — layout density, spacing, and touch-target guidance.
- [Material shape scale](https://m3.material.io/styles/shape/corner-radius-scale) — current Material 3 / Expressive corner-size tokens.
- [Material 3 Expressive](https://m3.material.io/blog/building-with-m3-expressive) — expressive principles and updates.
- [Material Components for Android (Compose)](https://developer.android.com/develop/ui/compose/designsystems/material3) — native implementation reference.
- [React Native Paper](https://callstack.github.io/react-native-paper/) — the component library used here.

## 3. Gaps and deviations

Material guidance will not cover every case, and the component library will not implement everything Material specifies.

- **Gaps** are cases Material does not specify. Resolve them case by case, choosing the closest supported Material component, token, or platform convention.
- **Deviations** are deliberate departures from Material guidance.

Any deviation must be marked at the code site with a comment giving the reason, in the form:

```
// DESIGN_DEVIATION: <what deviates> — <reason> — <Material reference, if any>
```

Deviations are decided per case. There is no general license to depart from Material guidance, and an undocumented deviation is a bug.

## 4. Text casing

**Preference:** user-facing text is lowercase. This includes headings, labels, buttons, placeholders, hints, and error messages. It applies to app-authored copy only; user data and server/API responses keep their original casing.

This is a personal preference and is therefore a deviation from Material guidance, which uses sentence case. It applies broadly and is recorded here once rather than annotated at every text site. Settings titles in the app bar are included.

## 5. Library context

Implementation is built on `react-native-paper` v5 and `@pchmn/expo-material3-theme`. Where React Native Paper lacks a Material 3 Expressive component or behavior, use the closest Material-aligned alternative that the library supports. Component-level choices made this way are gaps under §3; record them at the code site when they affect behavior or appearance.

`utils/spacing.ts` contains app consistency values. Material provides adaptive spacing and density guidance, not a mandatory universal 4–48 dp spacing-token set. Treat the app values as implementation conveniences and choose component dimensions, shape tokens, and touch targets from the relevant Material specification. The 48 dp common target size is an accessibility target, not a spacing token.
