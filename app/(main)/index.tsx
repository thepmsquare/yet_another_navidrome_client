import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, View } from "react-native";
import { ActivityIndicator, Button, Surface, Text } from "react-native-paper";

import { HOME_SECTIONS, type HomeSectionDefinition } from "@/components/home";
import { useConnectivity } from "@/contexts/ConnectivityContext";
import { client_app_sync } from "@/services/api";
import { getHomeSections, resolveHomeSections } from "@/services/homeSections";
import { homeStyles } from "@/stylesheets";
import { useAppTheme } from "@/types";

export default function HomeScreen() {
  const router = useRouter();
  const theme = useAppTheme();
  const { manualOfflineMode } = useConnectivity();
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [sectionsLoaded, setSectionsLoaded] = useState(false);
  const [sections, setSections] =
    useState<HomeSectionDefinition[]>(HOME_SECTIONS);

  const loadSections = useCallback(() => {
    getHomeSections()
      .then((configs) => {
        setSections(resolveHomeSections(configs));
      })
      .catch((err) => {
        console.error("failed to load home sections:", err);
      })
      .finally(() => {
        setSectionsLoaded(true);
      });
  }, []);

  useEffect(() => {
    loadSections();
  }, [loadSections]);

  useFocusEffect(
    useCallback(() => {
      loadSections();
    }, [loadSections]),
  );

  const onRefresh = useCallback(() => {
    if (manualOfflineMode) {
      loadSections();
      setRefreshing(false);
      return;
    }
    setRefreshing(true);
    client_app_sync(false)
      .catch((err) => {
        console.error("failed to refresh home:", err);
      })
      .finally(() => {
        setRefreshing(false);
      });
  }, [manualOfflineMode, loadSections]);

  return (
    <Surface style={homeStyles.page}>
      <ScrollView
        contentContainerStyle={homeStyles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[theme.colors.primary]}
            tintColor={theme.colors.primary}
            progressBackgroundColor={theme.colors.surfaceContainerHighest}
          />
        }
      >
        <View style={homeStyles.headerContainer}>
          <Text variant="titleLarge" accessibilityRole="header">
            home
          </Text>
        </View>

        {!sectionsLoaded ? (
          <View
            style={[
              homeStyles.loadingCard,
              { backgroundColor: theme.colors.surfaceContainerHighest },
            ]}
            accessibilityRole="progressbar"
            accessibilityLabel="loading home sections"
          >
            <ActivityIndicator animating color={theme.colors.primary} />
            <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
              loading home sections
            </Text>
          </View>
        ) : sections.length === 0 ? (
          <View
            style={[
              homeStyles.emptyCard,
              homeStyles.noSectionsCard,
              { backgroundColor: theme.colors.surfaceContainerHighest },
            ]}
          >
            <Text variant="titleMedium" accessibilityRole="header">
              no home sections are visible
            </Text>
            <Text
              variant="bodyMedium"
              style={{ color: theme.colors.onSurfaceVariant, textAlign: "center" }}
            >
              choose which sections to show in settings
            </Text>
            <Button
              mode="contained"
              icon="tune"
              onPress={() => router.push("/(main)/settings")}
            >
              customize home
            </Button>
          </View>
        ) : (
          sections.map((section) => {
            const SectionComponent = section.component;
            return <SectionComponent key={section.id} />;
          })
        )}
      </ScrollView>
    </Surface>
  );
}
