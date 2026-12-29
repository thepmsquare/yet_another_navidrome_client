import { StyleSheet } from "react-native";

import { spacing } from "@/utils/spacing";

export const songsStyles = StyleSheet.create({
  page: {
    flex: 1,
  },
  listActionsRow: {
    paddingHorizontal: spacing.md,
    marginTop: 0,
    marginBottom: spacing.sm,
  },
  searchbar: {
    marginHorizontal: spacing.md,
    marginBottom: spacing.sm,
  },
  sortRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.md,
    marginBottom: spacing.sm,
  },
  listContent: {
    paddingHorizontal: spacing.sm,
    paddingBottom: spacing.xxl + spacing.xl,
  },
  artwork: {
    width: spacing.xxl,
    height: spacing.xxl,
    borderRadius: spacing.sm,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: spacing.lg,
  },
  emptyState: {
    minHeight: 160,
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
    padding: spacing.lg,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
  },
});
