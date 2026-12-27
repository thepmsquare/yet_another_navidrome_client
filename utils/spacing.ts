/**
 * spacing tokens
 *
 * single source of truth for all spacing values in the app.
 * these are project consistency tokens, not a prescribed material spacing scale.
 *
 * usage:
 *   import { spacing } from "@/utils/spacing";
 *   gap: spacing.md      // 16
 *   padding: spacing.md  // 16
 */
export const spacing = {
  /** 4dp — tight internal gaps, e.g. icon-to-label */
  xs: 4,
  /** 8dp — between related elements within a component, section title → card */
  sm: 8,
  /** 16dp — standard card padding, between form fields, horizontal page margin */
  md: 16,
  /** 24dp — between sections on a page */
  lg: 24,
  /** 32dp — major section or hero spacing */
  xl: 32,
  /** 48dp — large layout spacing */
  xxl: 48,
} as const;

/**
 * shape tokens
 *
 * app shape values based on the material 3 corner-radius scale.
 * this set is intentionally a subset; it is not the complete material scale.
 */
export const shape = {
  none: 0,
  extraSmall: 4,
  small: 8,
  medium: 12,
  large: 16,
  largeIncreased: 20,
  extraLarge: 28,
  extraLargeIncreased: 32,
  extraExtraLarge: 48,
  full: 9999,
} as const;

/** Common Material accessibility target size; not a spacing token. */
export const minimumTouchTarget = 48;
