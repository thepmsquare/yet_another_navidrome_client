import * as Clipboard from "expo-clipboard";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { useRef, useState } from "react";
import { Linking, ScrollView, View } from "react-native";
import {
  Button,
  Icon,
  Snackbar,
  Surface,
  Text,
  TextInput,
} from "react-native-paper";

import { ConnectProgress } from "@/components/ConnectProgress";
import { login, notifyAuthState, pingFastestServer } from "@/services/api";
import { pickProfileFile } from "@/services/backup";
import {
  setAutoCacheEnabled,
  setAutoCacheMaxBytes,
  setDownloadWifiOnlySetting,
  setHapticsEnabled,
  setScrobbleMinDuration,
  setScrobbleMinPercent,
  setSyncMeta,
} from "@/services/db";
import { setFontFamily } from "@/services/fontFamily";
import { setLyricsMode } from "@/services/lyrics";
import { updateKeepPlayingOnAppDismissed } from "@/services/player";
import { connectStyles } from "@/stylesheets";
import { ConnectStage, ServerUrlItem, useAppTheme } from "@/types";
import { handleNetworkOrOfflineError } from "@/utils/network";
import { APP_FULL_NAME, APP_SUBTITLE } from "@/utils/constants";

const MAX_ALTERNATIVE_URLS = 4;

function isNonEmptyUrl(url: string): boolean {
  const trimmed = url.trim();
  return trimmed !== "" && trimmed !== "https://" && trimmed !== "http://";
}

function normalizeServerUrl(url: string): string {
  const trimmed = url.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function isValidServerUrl(url: string): boolean {
  if (!isNonEmptyUrl(url)) return false;

  try {
    const parsed = new URL(normalizeServerUrl(url));
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      parsed.hostname.length > 0
    );
  } catch {
    return false;
  }
}

export default function ConnectScreen() {
  const router = useRouter();
  const theme = useAppTheme();
  const [serverUrl, setServerUrl] = useState("https://");
  const [alternativeUrls, setAlternativeUrls] = useState<string[]>([]);
  const [activeServerUrl, setActiveServerUrl] = useState<string>("");
  const [activeServerLabel, setActiveServerLabel] =
    useState<string>("server url");
  const [configuredAlternativeUrls, setConfiguredAlternativeUrls] = useState<
    string[]
  >([]);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [connectStage, setConnectStage] = useState<ConnectStage>("ping");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const passwordInputRef = useRef<any>(null);
  const [snackbarVisible, setSnackbarVisible] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState("");
  const [urlTouched, setUrlTouched] = useState(false);
  const [usernameTouched, setUsernameTouched] = useState(false);
  const [passwordTouched, setPasswordTouched] = useState(false);

  const hasValidPrimaryUrl = isValidServerUrl(serverUrl);
  const hasValidAlternativeUrl = alternativeUrls.some(isValidServerUrl);
  const urlError =
    urlTouched && !isValidServerUrl(serverUrl)
      ? "enter a valid server url"
      : undefined;
  const usernameError =
    usernameTouched && !username.trim() ? "enter your username" : undefined;
  const passwordError =
    passwordTouched && !password.trim() ? "enter your password" : undefined;
  const canAddAlternativeUrl =
    alternativeUrls.length < MAX_ALTERNATIVE_URLS &&
    hasValidPrimaryUrl &&
    alternativeUrls.every(isNonEmptyUrl);

  function showSnackbar(message: string) {
    setSnackbarMessage(message);
    setSnackbarVisible(true);
  }

  function handleAddAlternativeUrl() {
    if (!canAddAlternativeUrl) return;
    setAlternativeUrls((prev) => [...prev, "https://"]);
  }

  function handleRemoveAlternativeUrl(index: number) {
    setAlternativeUrls((prev) => prev.filter((_, i) => i !== index));
  }

  function handleUpdateAlternativeUrl(index: number, text: string) {
    setAlternativeUrls((prev) => {
      const updated = [...prev];
      updated[index] = text;
      return updated;
    });
  }

  async function handlePaste() {
    try {
      const text = await Clipboard.getStringAsync();
      const trimmed = text?.trim();
      if (!trimmed) {
        showSnackbar("clipboard is empty");
        return;
      }
      if (/^https?:\/\//i.test(trimmed)) {
        setServerUrl(trimmed);
      } else {
        setServerUrl(`https://${trimmed}`);
      }
      showSnackbar("url pasted from clipboard");
    } catch (error: any) {
      showSnackbar(error?.message || "could not read clipboard");
    }
  }

  function handleClear() {
    setServerUrl("https://");
  }

  async function handlePing() {
    const primaryTarget = serverUrl.trim()
      ? normalizeServerUrl(serverUrl)
      : "";
    if (!isValidServerUrl(primaryTarget)) {
      setUrlTouched(true);
      showSnackbar("please enter a valid server url");
      return;
    }
    setUrlTouched(false);
    if (primaryTarget !== serverUrl) setServerUrl(primaryTarget);

    const candidateUrls: ServerUrlItem[] = [];
    if (primaryTarget) {
      candidateUrls.push({ url: primaryTarget, label: "server url" });
    }

    alternativeUrls.forEach((alt, index) => {
      if (!isNonEmptyUrl(alt)) return;
      const trimmed = normalizeServerUrl(alt);
      if (!isValidServerUrl(trimmed)) return;
      if (!candidateUrls.some((c) => c.url === trimmed)) {
        candidateUrls.push({
          url: trimmed,
          label: `alternative url ${index + 1}`,
        });
      }
    });

    setLoading(true);

    try {
      const winner = await pingFastestServer(candidateUrls);
      const chosenUrl = winner.candidate.url;
      const chosenLabel = winner.candidate.label ?? "server url";

      await SecureStore.setItemAsync("subsonicVersion", winner.version);
      if (winner.serverVersion) {
        await SecureStore.setItemAsync("navidromeVersion", winner.serverVersion);
      } else {
        await SecureStore.deleteItemAsync("navidromeVersion");
      }
      await SecureStore.setItemAsync("serverUrl", chosenUrl);
      await SecureStore.setItemAsync("serverUrlLabel", chosenLabel);
      await SecureStore.setItemAsync(
        "serverUrls",
        JSON.stringify(candidateUrls),
      );

      setActiveServerUrl(chosenUrl);
      setActiveServerLabel(chosenLabel);
      setConfiguredAlternativeUrls(
        candidateUrls.map((c) => c.url).filter((u) => u !== chosenUrl),
      );
      setConnectStage("login");
    } catch (error: any) {
      if (!handleNetworkOrOfflineError(error)) {
        showSnackbar(error?.message ? error.message.toLowerCase() : "ping failed");
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleLogin() {
    setUsernameTouched(true);
    setPasswordTouched(true);
    if (!username.trim() || !password.trim()) {
      showSnackbar("please fill in all fields");
      return;
    }
    setUsernameTouched(false);
    setPasswordTouched(false);
    setLoading(true);

    const loginUrl = activeServerUrl || serverUrl;

    try {
      await login({
        serverUrl: loginUrl,
        username,
        password,
      });
      await SecureStore.setItemAsync("username", username);
      await SecureStore.setItemAsync("password", password);
      notifyAuthState(true);
      router.replace({ pathname: "/sync", params: { initial: "true" } });
    } catch (error: any) {
      if (!handleNetworkOrOfflineError(error)) {
        showSnackbar(error?.message ? error.message.toLowerCase() : "login failed");
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleImportProfile() {
    try {
      const profile = await pickProfileFile();
      if (!profile) {
        return;
      }

      let targetUrl = profile.server_url.trim();
      if (!/^https?:\/\//i.test(targetUrl)) {
        targetUrl = `https://${targetUrl}`;
      }

      let candidateUrls: ServerUrlItem[] = [];
      if (
        Array.isArray(profile.server_urls) &&
        profile.server_urls.length > 0
      ) {
        candidateUrls = profile.server_urls;
      } else if (
        Array.isArray(profile.alternative_server_urls) &&
        profile.alternative_server_urls.length > 0
      ) {
        candidateUrls = [
          { url: targetUrl, label: "server url" },
          ...profile.alternative_server_urls.map((alt, i) => ({
            url: /^https?:\/\//i.test(alt.trim())
              ? alt.trim()
              : `https://${alt.trim()}`,
            label: `alternative url ${i + 1}`,
          })),
        ];
      } else {
        candidateUrls = [{ url: targetUrl, label: "server url" }];
      }

      setImporting(true);

      const winner = await pingFastestServer(candidateUrls);
      await SecureStore.setItemAsync("subsonicVersion", winner.version);
      if (winner.serverVersion) {
        await SecureStore.setItemAsync("navidromeVersion", winner.serverVersion);
      } else {
        await SecureStore.deleteItemAsync("navidromeVersion");
      }
      await SecureStore.setItemAsync("serverUrl", winner.candidate.url);
      await SecureStore.setItemAsync(
        "serverUrlLabel",
        winner.candidate.label ?? "server url",
      );
      await SecureStore.setItemAsync(
        "serverUrls",
        JSON.stringify(candidateUrls),
      );

      await login({
        serverUrl: winner.candidate.url,
        username: profile.username,
        password: profile.password,
      });

      await SecureStore.setItemAsync("username", profile.username);
      await SecureStore.setItemAsync("password", profile.password);

      if (profile.settings) {
        if (profile.settings.auto_cache_enabled !== undefined) {
          setAutoCacheEnabled(profile.settings.auto_cache_enabled);
        }
        if (profile.settings.auto_cache_max_bytes !== undefined) {
          setAutoCacheMaxBytes(profile.settings.auto_cache_max_bytes);
        }
        if (profile.settings.scrobble_min_duration !== undefined) {
          setScrobbleMinDuration(profile.settings.scrobble_min_duration);
        }
        if (profile.settings.scrobble_min_percent !== undefined) {
          setScrobbleMinPercent(profile.settings.scrobble_min_percent);
        }
        if (profile.settings.keep_playing_on_app_dismissed !== undefined) {
          await updateKeepPlayingOnAppDismissed(
            profile.settings.keep_playing_on_app_dismissed,
          );
        }
        if (profile.settings.lyrics_mode !== undefined) {
          setLyricsMode(profile.settings.lyrics_mode);
        }
        if (profile.settings.haptics_enabled !== undefined) {
          setHapticsEnabled(profile.settings.haptics_enabled);
        }
        if (profile.settings.download_wifi_only !== undefined) {
          setDownloadWifiOnlySetting(profile.settings.download_wifi_only);
        }
        if (profile.settings.font_family !== undefined) {
          setFontFamily(profile.settings.font_family);
        }
      }

      if (
        profile.settings?.keep_playing_on_app_dismissed === undefined &&
        profile.stop_playback_on_task_removed !== undefined
      ) {
        await updateKeepPlayingOnAppDismissed(
          !profile.stop_playback_on_task_removed,
        );
      }

      if (profile.stop_playback_on_task_removed !== undefined) {
        setSyncMeta(
          "stop_playback_on_task_removed",
          String(profile.stop_playback_on_task_removed),
        );
      }

      if (profile.home_sections !== undefined) {
        setSyncMeta("home_sections", JSON.stringify(profile.home_sections));
      }

      notifyAuthState(true);
      router.replace({ pathname: "/sync", params: { initial: "true" } });
    } catch (error: any) {
      showSnackbar(error?.message ? error.message.toLowerCase() : "could not import profile");
    } finally {
      setImporting(false);
    }
  }

  async function handleTryDemo() {
    setDemoLoading(true);
    const demoUrl = "https://demo.navidrome.org";
    const demoUser = "demo";
    const demoPass = "demo";

    try {
      const demoCandidates: ServerUrlItem[] = [
        { url: demoUrl, label: "server url" },
      ];
      const winner = await pingFastestServer(demoCandidates);
      await SecureStore.setItemAsync("subsonicVersion", winner.version);
      if (winner.serverVersion) {
        await SecureStore.setItemAsync("navidromeVersion", winner.serverVersion);
      } else {
        await SecureStore.deleteItemAsync("navidromeVersion");
      }
      await SecureStore.setItemAsync("serverUrl", winner.candidate.url);
      await SecureStore.setItemAsync(
        "serverUrlLabel",
        winner.candidate.label ?? "server url",
      );
      await SecureStore.setItemAsync(
        "serverUrls",
        JSON.stringify(demoCandidates),
      );

      await login({
        serverUrl: winner.candidate.url,
        username: demoUser,
        password: demoPass,
      });

      await SecureStore.setItemAsync("username", demoUser);
      await SecureStore.setItemAsync("password", demoPass);

      notifyAuthState(true);
      router.replace({ pathname: "/sync", params: { initial: "true" } });
    } catch (error: any) {
      if (!handleNetworkOrOfflineError(error)) {
        showSnackbar(
          error?.message
            ? error.message.toLowerCase()
            : "could not connect to demo server",
        );
      }
    } finally {
      setDemoLoading(false);
    }
  }

  async function handleVisitWebsite() {
    try {
      await Linking.openURL("https://www.navidrome.org");
    } catch {
      showSnackbar("could not open website");
    }
  }

  function handleLearnMore() {
    router.push("/learn-more");
  }

  const isConnectDisabled =
    loading ||
    importing ||
    demoLoading ||
    (!hasValidPrimaryUrl && !hasValidAlternativeUrl);

  return (
    <Surface style={connectStyles.page}>
      <ScrollView
        contentContainerStyle={connectStyles.scrollContent}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <View style={connectStyles.brandingGroup}>
          <Image
            source={require("@/assets/branding/foreground_layer_white.png")}
            style={connectStyles.icon}
            tintColor={theme.colors.primary}
            contentFit="contain"
            accessibilityLabel="app icon"
          />
          <View style={connectStyles.header}>
            <Text variant="titleLarge" style={connectStyles.appName}>
              {APP_FULL_NAME}
            </Text>
            {APP_SUBTITLE ? (
              <Text
                variant="titleSmall"
                style={[
                  connectStyles.appSubtitle,
                  { color: theme.colors.onSurfaceVariant },
                ]}
              >
                {APP_SUBTITLE}
              </Text>
            ) : null}
          </View>
        </View>

        <Surface
          elevation={0}
          style={[
            connectStyles.form,
            { backgroundColor: theme.colors.surfaceContainerHighest },
          ]}
        >
          <Text variant="titleMedium">
            {connectStage === "ping"
              ? "connect to your server"
              : "account credentials"}
          </Text>
          <ConnectProgress
            stage={connectStage}
            loading={loading || importing}
          />
          {connectStage === "ping" ? (
            <>
              <TextInput
                mode="outlined"
                label="server url"
                value={serverUrl}
                onChangeText={(value) => {
                  setServerUrl(value);
                }}
                onBlur={() => setUrlTouched(true)}
                error={!!urlError}
                accessibilityLabel="server url"
                accessibilityHint={
                  urlError ?? "enter the address of your navidrome server"
                }
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="url"
                textContentType="URL"
                keyboardType="url"
                returnKeyType="go"
                  onSubmitEditing={() => void handlePing()}
                autoFocus
                left={<TextInput.Icon icon="server" />}
                right={
                  serverUrl !== "https://" &&
                  serverUrl !== "http://" &&
                  serverUrl !== "" ? (
                    <TextInput.Icon
                      icon="close-circle-outline"
                      onPress={handleClear}
                      accessibilityLabel="clear"
                    />
                  ) : (
                    <TextInput.Icon
                      icon="content-paste"
                      onPress={handlePaste}
                      accessibilityLabel="paste from clipboard"
                    />
                  )
                }
              />
              {urlError ? (
                <Text
                  variant="bodySmall"
                  accessibilityRole="alert"
                  style={[connectStyles.errorText, { color: theme.colors.error }]}
                >
                  {urlError}
                </Text>
              ) : null}

              {alternativeUrls.map((altUrl, index) => (
                <TextInput
                  key={`alt-url-${index}`}
                  mode="outlined"
                  label={`alternative url ${index + 1}`}
                  value={altUrl}
                  onChangeText={(text) =>
                    handleUpdateAlternativeUrl(index, text)
                  }
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="url"
                  textContentType="URL"
                  keyboardType="url"
                  returnKeyType="go"
                onSubmitEditing={() => void handlePing()}
                  left={<TextInput.Icon icon="server-network" />}
                  right={
                    <TextInput.Icon
                      icon="trash-can-outline"
                      onPress={() => handleRemoveAlternativeUrl(index)}
                      accessibilityLabel="remove alternative url"
                    />
                  }
                />
              ))}

              {canAddAlternativeUrl && (
                <Button
                  mode="text"
                  icon="plus"
                  compact
                  style={connectStyles.addAlternativeButton}
                  onPress={handleAddAlternativeUrl}
                  disabled={loading || importing || demoLoading}
                >
                  {alternativeUrls.length === 0
                    ? "add alternative url"
                    : "add another alternative url"}
                </Button>
              )}

              <Button
                mode="contained"
                onPress={handlePing}
                disabled={isConnectDisabled}
                loading={loading}
              >
                {loading ? "connecting..." : "connect"}
              </Button>
              <Button
                mode="outlined"
                onPress={handleImportProfile}
                disabled={loading || importing || demoLoading}
                loading={importing}
                icon="file-import"
              >
                {importing ? "importing profile..." : "import profile"}
              </Button>
            </>
          ) : (
            <>
              <View style={connectStyles.serverInfoContainer}>
                <View style={connectStyles.serverInfoRow}>
                  <Icon
                    source="server"
                    size={18}
                    color={theme.colors.onSurfaceVariant}
                  />
                  <Text
                    variant="bodySmall"
                    numberOfLines={1}
                    ellipsizeMode="middle"
                    style={[
                      connectStyles.serverInfoText,
                      { color: theme.colors.onSurfaceVariant },
                    ]}
                  >
                    {activeServerLabel
                      ? `${activeServerLabel} (${activeServerUrl || serverUrl})`
                      : activeServerUrl || serverUrl}
                  </Text>
                </View>
                {configuredAlternativeUrls.length > 0 && (
                  <Text
                    variant="labelSmall"
                    style={{
                      color: theme.colors.onSurfaceVariant,
                      paddingLeft: 26,
                    }}
                  >
                    {configuredAlternativeUrls.length === 1
                      ? "+ 1 alternative url configured"
                      : `+ ${configuredAlternativeUrls.length} alternative urls configured`}
                  </Text>
                )}
              </View>

              <TextInput
                mode="outlined"
                label="username"
                value={username}
                onChangeText={(value) => {
                  setUsername(value);
                  if (usernameTouched) setUsernameTouched(false);
                }}
                onBlur={() => setUsernameTouched(true)}
                error={!!usernameError}
                accessibilityLabel="username"
                accessibilityHint="enter your navidrome username"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="username"
                textContentType="username"
                returnKeyType="next"
                onSubmitEditing={() => passwordInputRef.current?.focus()}
                autoFocus
                left={<TextInput.Icon icon="account" />}
                right={
                  username ? (
                    <TextInput.Icon
                      icon="close-circle-outline"
                      onPress={() => setUsername("")}
                      accessibilityLabel="clear username"
                    />
                  ) : null
                }
              />
              {usernameError ? (
                <Text
                  variant="bodySmall"
                  accessibilityRole="alert"
                  style={[connectStyles.errorText, { color: theme.colors.error }]}
                >
                  {usernameError}
                </Text>
              ) : null}
              <TextInput
                ref={passwordInputRef}
                mode="outlined"
                label="password"
                value={password}
                onChangeText={(value) => {
                  setPassword(value);
                  if (passwordTouched) setPasswordTouched(false);
                }}
                onBlur={() => setPasswordTouched(true)}
                error={!!passwordError}
                accessibilityLabel="password"
                accessibilityHint="enter your navidrome password"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="password"
                textContentType="password"
                secureTextEntry={!showPassword}
                returnKeyType="go"
                onSubmitEditing={() => void handleLogin()}
                left={<TextInput.Icon icon="lock" />}
                right={
                  <TextInput.Icon
                    icon={showPassword ? "eye-off" : "eye"}
                    onPress={() => setShowPassword((prev) => !prev)}
                    accessibilityLabel={
                      showPassword ? "hide password" : "show password"
                    }
                  />
                }
              />
              {passwordError ? (
                <Text
                  variant="bodySmall"
                  accessibilityRole="alert"
                  style={[connectStyles.errorText, { color: theme.colors.error }]}
                >
                  {passwordError}
                </Text>
              ) : null}

              <Button
                mode="contained"
                onPress={handleLogin}
                disabled={
                  loading || demoLoading || !username.trim() || !password.trim()
                }
                loading={loading}
              >
                {loading ? "logging in..." : "login"}
              </Button>
              <Button
                mode="text"
                onPress={() => setConnectStage("ping")}
                disabled={loading || demoLoading}
                icon="arrow-left"
              >
                change server url
              </Button>
            </>
          )}
        </Surface>

        {connectStage === "ping" && (
          <Surface
            elevation={0}
            style={[
              connectStyles.aboutCard,
              { backgroundColor: theme.colors.surfaceContainerHighest },
            ]}
          >
            <Text variant="titleMedium">new to navidrome?</Text>
            <Text
              variant="bodyMedium"
              style={{ color: theme.colors.onSurfaceVariant }}
            >
              get started by exploring a live demo, learning how it works, or
              visiting the official website.
            </Text>
            <View style={connectStyles.aboutActions}>
              <Button
                mode="contained-tonal"
                icon="play-circle-outline"
                onPress={handleTryDemo}
                loading={demoLoading}
                disabled={loading || importing || demoLoading}
              >
                try demo
              </Button>
              <View style={connectStyles.aboutSecondaryRow}>
                <Button
                  mode="outlined"
                  icon="information-outline"
                  onPress={handleLearnMore}
                  disabled={loading || importing || demoLoading}
                  style={connectStyles.aboutSecondaryButton}
                >
                  learn more
                </Button>
                <Button
                  mode="outlined"
                  icon="web"
                  onPress={handleVisitWebsite}
                  disabled={loading || importing || demoLoading}
                  style={connectStyles.aboutSecondaryButton}
                >
                  visit website
                </Button>
              </View>
            </View>
          </Surface>
        )}
      </ScrollView>
      <Snackbar
        visible={snackbarVisible}
        onDismiss={() => setSnackbarVisible(false)}
        duration={2500}
        action={{
          label: "dismiss",
          onPress: () => setSnackbarVisible(false),
        }}
      >
        {snackbarMessage}
      </Snackbar>
    </Surface>
  );
}
