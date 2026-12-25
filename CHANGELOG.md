# changelog

## unreleased

### user release notes

- add remove from playlist to track context menus while editing a playlist.
- add in-app event log viewer and debug log export in settings.

### internal notes

- pass an optional removal callback through `SongRow` and `SongContextMenuModal`, and add coverage for context-menu removal.
- move `home_sections`, `last_seen_version_code`, `legacy_cache_prompt_dismissed`, `legacy_cache_cleared_bytes`, and `stop_playback_on_task_removed` from `expo-secure-store` into sqlite `sync_meta` via a one-time migration (`services/migration/secureStoreSettings.ts`), updating `app/_layout.tsx`, `services/backup.ts`, `app/(auth)/connect.tsx`, `services/homeSections.ts`, `services/session.ts`, `services/migration/settings.ts`, and tests; add a follow-up todo to evaluate native `SharedPreferences` mirroring for `stop_playback_on_task_removed`.
- add `event_logs` sqlite ring buffer (`services/db.ts`), `types/eventLog.ts`, `services/eventLog.ts` (secret redaction, global js error handler, formatting, and file export), `app/event-log.tsx` viewer with search, level filters, copy, export, and clear (using `statusBarHeight={0}` on `Appbar.Header`), diagnostics actions in `app/(main)/settings.tsx`, and bulk playlist-add failure logging in `services/api.ts` and `components/AddToPlaylistModal.tsx`, with unit and screen tests.

## 2.49.0+101

### user release notes

- add offline mode toggle in settings, offline status banner, and dimmed unavailable items.
- auto-switch server urls on network drops with a snackbar, and pause/resume downloads cleanly.
- recover mid-stream drops with retry or skip to next cached track.
- queue favorites, ratings, and playlist additions offline in pending actions.

### internal notes

- extend `DownloadServiceModule.kt` and `modules/download-service/index.ts` with `getNetworkState`, `addNetworkStateListener`, and transport-aware `onNetworkChanged` events (`wifi`, `cellular`, `other`, `none`).
- add `AbortController` timeouts to `ping` and `pingFastestServer` in `services/api.ts`, `getManualOfflineModeSetting`/`setManualOfflineModeSetting` in `services/db.ts`, `services/connectivity.ts`, `contexts/ConnectivityContext.tsx`, and `components/OfflineStatusBanner.tsx`, with unit tests in `__tests__/services/connectivity.test.ts`.
- add `cachedOnly` filtering to `services/db.ts`, wire `manualOfflineMode` into home, search, library, and detail screens, and dim uncached items in `SongRow` and `AlbumCard` with tests in `__tests__/components/SongRow.offline.test.tsx`.
- add `subscribeServerConnectionChange` in `services/connection.ts`, foreground recovery backoff, parallel probing when unreachable, and failover snackbar in `services/connectivity.ts`, plus checking spinner in `OfflineStatusBanner.tsx`.
- add `pending_mutations` table and helpers in `services/db.ts`, `services/mutationQueue.ts` with optimistic updates and reconnect auto-flush in `services/connectivity.ts`, wire `queueable*` helpers into player and UI modals, and generalize `app/(main)/library/scrobbles.tsx` into `pending actions` with unit tests in `__tests__/services/mutationQueue.test.ts`.
- add mid-stream interruption recovery (`streamError`, `retryCurrentStream`, `skipToNextCachedTrack`, upcoming queue URI refresh on failover) in `services/player.ts` and `app/player.tsx`, and pause/auto-resume download queue on offline drops in `services/songCache.ts`, with tests in `__tests__/services/playerResilience.test.ts`.

## 2.48.0+100

### user release notes

- warn before exporting a profile backup that server passwords are saved in plaintext.
- add play and shuffle buttons below the sort controls on the available offline, tracks, and favorites screens.

### internal notes

- gate `exportBackupToFile` in `app/(main)/settings.tsx` behind a confirmation alert, add a plaintext notice in the data section, and add unit tests in `__tests__/screens/settings.test.tsx`.
- add `sweepStaleTempFiles` in `services/songCache.ts` and invoke it at startup in `app/_layout.tsx` to clean up `.tmp` files older than 1 hour in `manual-cache`, `auto-cache`, and `cover-cache` when not belonging to an active download.
- add `showCacheButton` option to `DetailActionsRow` and render it below the sort controls in `app/(main)/library/offline.tsx`, `app/(main)/library/songs.tsx`, and `app/(main)/library/favorites.tsx` (tracks tab), with tests in `__tests__/screens/offline.test.tsx`.
- add `components/ConfirmDialog.tsx` (`Portal` + `Dialog`) and replace all 14 UI `Alert.alert` calls across settings, queue, scrobbles, and cache/save/playback-queue components, with unit tests.

## 2.47.1+99

### user release notes

- fix: restore repeat mode and shuffle state when app is re opened.
- display the Navidrome server version in settings when reported by the server.

## 2.47.0+98

### user release notes

- see how much space the app and your downloaded music use in settings.
- remove unused phone storage permissions so the app asks for less access.

### internal notes

- add native `storagestats` expo module (`storagestatsmanager`, `statfs`, `os.lstat` allocated block usage), `services/storagebreakdown.ts`, and `components/storagebreakdownsection.tsx` in settings.
- add `withremovestoragepermissions` config plugin in `app.config.ts` to strip `read_external_storage` and `write_external_storage` merged from `expo-file-system` and `expo-image`.
- add `usefocuseffect` to `expo-router` mock in `settings.test.tsx` and fix `useeffect` dependencies in `appbottombar.tsx`.

## 2.46.2+97

### user release notes

- allow tapping album, artist, and playlist cover artwork to view it full screen.
- load full-resolution artwork in the background on player, detail, and expanded artwork screens.
- fix test audio button not playing sound in release builds.

### internal notes

- wire ModalArtViewer into AlbumDetailScreen, ArtistDetailScreen, and PlaylistDetailScreen, and guard handleArtPress in PlayerScreen when artwork URL is unavailable.
- define 3-tier artwork size constants (300, 600, native) in utils/constants.ts, align thumbnail cache keys, make getCoverArtBaseUrl size-aware for native requests, and add useProgressiveArtwork for 600px-to-native background upgrades.
- resolve scheme-less raw resource URIs via RawResourceDataSource and settle playTestSound promise on ExoPlayer ready/error in AudioPlaybackModule.kt.

## 2.46.1+96

### user release notes

- reset to the first track (paused) after the queue ends.
- update mini player immediately on app resume and preserve background auto-cache entries.
- fix duplicate scrobbles after background playback and stale track info when removing the playing song from the queue.
- refresh playlists list immediately after editing a playlist.

### internal notes

- seek to first timeline window on Player.STATE_ENDED in AudioPlaybackService and suppress spurious now-playing pings within 2s of queue end in services/player.ts.
- extract reconcilePendingAutoCache (clearing pending native auto-cache tracks before reconciling after state sync) and pass song suffix in buildPlaylistItem.
- handle MEDIA_ITEM_TRANSITION_REASON_PLAYLIST_CHANGED in AudioPlaybackService, dedupe completed-track scrobbles with native timestamps in drainCompletedTracks, and reset track/scrobble state in removeFromQueue.
- add useFocusEffect SQLite reload in PlaylistsScreen and update songCount/duration on trackDiff in PlaylistEditScreen.

## 2.46.0+95

### user release notes

- add skip duplicates option and already-in-playlist indicators in playlist checklists.
- allow editing empty and single-track playlists.
- cache playlist tracks locally for instant opening and offline browsing.
- add delete playlist confirmation in playlist menu and edit screen.
- add name, comment, and public editing in edit playlist screen.
- refresh cached artwork on force sync and clear image caches on logout.
- save cover art reliably during background auto-caching.

### internal notes

- add skipDuplicates toggle and already-present indicators to AddToPlaylistModal and AddSongsToPlaylistModal, plus getPlaylistIdsContainingSong and appendSongToPlaylist in services/db.ts.
- remove songs.length >= 2 guard from canEdit in PlaylistDetailScreen and add empty-playlist test coverage.
- add playlist_songs table, migration, and atomic sync/staging helpers in services/db.ts, and sync/on-demand playlist track caching in services/api.ts and playlist screens.
- add deletePlaylist in services/api.ts and deletePlaylistById in services/db.ts.
- add owner-gated delete confirmation dialogs in PlaylistContextMenuModal and PlaylistEditScreen.
- add name, comment, and public metadata editing to PlaylistEditScreen with dirty-state tracking and SQLite upsert on save.
- clear expo-image disk/memory caches on client_app_sync(true) and logout, and refresh cover-cache atomically via temp files with image validation.
- unify AudioPlaybackService notification artwork onto Glide (with copied bitmaps and shared GlideUrl cache keys), download cover-cache art during native background auto-caching, and align cacheKey usage in ModalArtViewer and PlaybackQueueView.

## 2.45.0+94

### user release notes

- add create playlist dialog in playlists screen and "add to playlist" sheet.
- fix mini player intermittently disappearing after backgrounding or navigating back from album/artist screens.
- fix library sync not pruning deleted tracks, albums, artists, and playlists.

### internal notes

- add createPlaylist in services/api.ts and CreatePlaylistDialog wired into PlaylistsScreen and AddToPlaylistModal.
- preserve bottomBarHeight across AppBottomBar unmounts (reset only on logout), always notify listeners on session hydration/resume in services/player.ts, and guard MiniPlayer horizontal swipes at queue boundaries.
- use SQLite temp staging tables with atomic transaction swap in services/db.ts and client_app_sync, guard against active/drifting server scans, and prune deleted songs from song_cache via deleteSongFromCache.

## 2.44.0+93

### user release notes

- ui refinements for reordering items in playback queue and home sections.
- add smart playlist indicator.
- add edit option in playlist menu.
- add "add to playlist" checklist in song options menu and music player.
- add edit playlist screen (wip) with support for:
  - reordering tracks.
  - adding tracks.
  - removing tracks.
- bug fixed in android notification (last song in queue, repeat mode icon).

### internal notes

- add reusable DraggableList component using react-native-gesture-handler and react-native-reanimated.
- add optional leftActions slot to SongRow and use it for left-aligned drag handles in PlaybackQueueSongRow.
- add updatePlaylist and computePlaylistReorderUpdate in services/api.ts with dedicated playlist edit screen.
- persist OpenSubsonic readOnly/readonly and validUntil playlist fields in sqlite and guard smart playlists from editing.
- add addSongToPlaylists batched helper in services/api.ts and AddToPlaylistModal wired into SongContextMenuModal and PlayerContent.
- add AddSongsToPlaylistModal with search/sort/checklist, extended FAB cleared above MiniPlayer, unsaved-changes dialog, per-track removal, and dirty-state save guard in PlaylistEditScreen.

## 2.43.1+92

### user release notes

- fix empty music player notification showing up on app startup.
- android specific optimisations.

### internal notes

- add plugins/withAndroidR8Optimization.js to enable proguard-android-optimize.txt and android.r8.optimizedResourceShrinking=true.
- add plugins/withAndroidEdgeToEdgeStyles.js to generate res/values-v35/styles.xml without deprecated statusBarColor and navigationBarColor attributes.
- remove unused expo-status-bar plugin from app.config.ts.

## 2.43.0+91

### user release notes

- add font family selector in settings (inter, roboto, poppins, outfit, plus jakarta sans, and system default).
- automatically clear incompatible legacy offline downloads on upgrade and show a one-time notice without stacking launch popups.
- rename app to "yet another navidrome client".

### internal notes

- load Google Fonts via expo-font in app/\_layout.tsx and configure React Native Paper typography dynamically via services/fontFamily.ts.
- persist font_family preference in sqlite sync_meta, include it in profile export/import, and add appearance selector dialog in settings.
- add LegacyOfflineDownloadsModal, defer launch modals past /sync and ChangelogModal, and auto-delete legacy offline cache with persisted dismissal state in app/\_layout.tsx.
- rebrand app display name, connect screen, constants, repository URL, docs, and privacy policy to "yet another navidrome client".

## 2.42.0+90

### user release notes

- swipe left or right on player artwork to switch tracks and auto-resume playback.
- drag up from mini player to expand the music player, and drag down to collapse.
- swipe up from music player for a 60% playback queue sheet.
- fix tap-to-expand artwork viewer and refine bottom bar spacing.

### internal notes

- implement pan gesture with react-native-reanimated and react-native-gesture-handler on player artwork.
- add smooth exit and enter transitions between tracks and spring snap-back physics.
- trigger playback upon track index changes in services/player.ts.
- bound artPressable with rounded borders and theme-aware ripple/press state styling.
- refactor ModalArtViewer to use react-native-paper Portal and Modal with expo-image and hardware back handling.
- add PlayerOverlayContext and ExpandablePlayer root overlay for 1:1 continuous drag-to-expand and drag-to-collapse transitions between MiniPlayer and PlayerContent.
- add continuous swipe-up and swipe-down queue sheet transition in PlayerContent and PlaybackQueueView.

## 2.41.0+89

### user release notes

- gradual volume fade-out during final 30 seconds of sleep timer.
- universal artist and playlist rows with options menu across library and search.
- swipe left and right gestures on mini player to change tracks.

### internal notes

- ramp down exoplayer volume smoothly in audioplaybackservice during the final 30 seconds of duration sleep timers.
- restore volume upon sleep timer completion or cancellation.
- expose getVolume in audioplaybackmodule and coordinate volume ramp in services/sleepTimer.ts.
- add universal ArtistRow and PlaylistRow components with ArtistContextMenuModal and PlaylistContextMenuModal.
- support play, shuffle play, add to queue, and favorite from artist and playlist context menus.
- adopt ArtistRow and PlaylistRow across artists, playlists, favorites, and search screens.
- implement Gesture.Pan with react-native-reanimated horizontal drag and spring animations on mini player track container.
- match mini player surface color to elevation.level2 for seamless bottom dock integration.

## 2.40.0+88

### user release notes

- library sync improvements using background service and progress notification.
- add download over wi-fi only toggle to pause caching on cellular.
- add gapless playback across playlist queue.
- fix player visuals staying on previous track on foreground return.
- reliable background scrobbling for completed tracks.
- fix sleep timer background reliability to cleanly stop music on time.
- reliable background auto-caching for upcoming playlist tracks.

### internal notes

- attach library sync to android foreground service (dataSync) with partial wake lock in modules/sync-service.
- add ongoing notification with batch progress updates and cancel action during sync.
- integrate foreground service lifecycle into client_app_sync in services/api.ts.
- add isWifiConnected and onNetworkChanged listener in modules/download-service using ConnectivityManager.NetworkCallback.
- pause active and queued downloads with "paused: waiting for wi-fi" notification when download over wi-fi only is enabled on cellular, and resume automatically on wi-fi reconnect.
- add acceptance test suite and typescript declarations for native exoplayer playlist playback and state synchronization.
- implement full native exoplayer playlist operations and event listeners in audioplaybackmodule and audioplaybackservice.
- synchronize authoritative native exoplayer playback state and playlist queue transitions into javascript player service.
- preserve exoplayer playback position and playWhenReady in audioplaybackservice updatePlaylistItemUri for active track index.
- ignore media_item_transition_reason_playlist_changed in audioplaybackservice onMediaItemTransition.
- keep active stream playback uninterrupted in services/player when cache download finishes and update playlist item uri upon track transition.
- synchronize activePlaybackTrackId, currentPlaybackSource, and state listeners on app foreground resume in services/player.
- add exoplayer network wakemode and record completed tracks history in audioplaybackservice for retroactive background scrobbling.
- scrobble previous track on media item transition and reconcile completed tracks on app resume in services/player.
- schedule native sleep timer using handler and alarmmanager in audioplaybackservice for doze mode reliability.
- cleanly stop exoplayer playback, release audio focus, and dismiss foreground notification upon native sleep timer expiry.
- synchronize sleep timer remaining seconds without drift on foreground return in services/sleepTimer.ts and services/player.ts.
- record auto-caching tracks on exoplayer auto transition in audioplaybackservice with background http download to auto-cache directory.
- expose getPendingAutoCacheTracks, clearPendingAutoCacheTracks, setAutoCacheEnabled, and setDownloadWifiOnly to javascript.
- reconcile native auto-cache tracks on app foreground resume and cold start hydration in services/player.ts and services/songCache.ts with fallback to js auto-cache.

## 2.39.0+87

### user release notes

- replace all mentions of "song(s)" with "track(s)".
- add favorites screen in library.

### internal notes

- update user-facing text from song/songs to track/tracks across all screens and components while preserving internal schemas, identifiers, and routes.
- add app/(main)/library/favorites.tsx with filter chips for tracks, albums, and artists with search and sort options.
- add getStarredSongs, getStarredAlbums, getStarredArtists, and their search functions in services/db.ts.

## 2.38.4+86

### user release notes

- replace alert popups with dismissible snackbars.

### internal notes

- replace native alert.alert calls across connect, learn-more, scrobbles, settings, and root layout with global snackbars, preserving alert dialogs exclusively for destructive confirmations.
- publish github release with version changelog notes and built apk asset upon open testing promotion in release pipeline.
- add release apk artifact download and changelog extraction steps to promote_to_open job in .github/workflows/release.yml.

## 2.38.3+85

### user release notes

- persist album artwork for offline cached songs.
- show dismissible offline snackbar when attempting internet-required actions while offline.

### internal notes

- download and persist album cover art locally during track caching and resolve cached covers before network urls.
- delete cached cover art files when the last associated cached song is removed.
- add global snackbar emitter in services/snackbar.ts and mount dismissible snackbar in app/\_layout.tsx.
- handle network failures and playback connection errors with non-blocking "unable to connect to server" feedback across streaming, sync, and downloads.

## 2.38.2+84

### user release notes

- fix resumable playback when tapping play on mini player after dismissing system media notification.

### internal notes

- dispatch onPlaybackStopped from native audio playback module when playback service stops.
- clear activePlaybackTrackId and preserve position in player service so tapping play reloads track and resumes from last position.
- ensure native exoplayer prepares if idle on play.

## 2.38.1+83

### user release notes

- fix audio focus ducking and phone call resumption regression.

### internal notes

- revert custom audio focus change listener to restore exoplayer native focus management.

## 2.38.0+82

### user release notes

- add audio focus ducking and transient loss recovery during interruptions.

### internal notes

- audit transient vs exclusive focus loss in audioplaybackservice: duck volume to 20% on transient loss with ducking and pause with auto-resume on calls.

## 2.37.3+81

### user release notes

- deployment streamlining.

### internal notes

- add cache across runs.

## 2.37.2+80

### user release notes

- deployment streamlining.

### internal notes

- fix ci: restore official google() and mavenCentral() as primary maven repositories with aliyun as fallback to prevent 502 failures on com.android.tools.\* artifacts.

## 2.37.1+79

### user release notes

- deployment streamlining.

### internal notes

- optimize release build pipeline: generate universal apk with bundletool from signed aab, increase runner jvm heap to 6gb with g1gc, and optimize native debug symbol extraction to symbol_table.

## 2.37.0+78

### user release notes

- improvements to crash reporting.
- improvements to song caching (use background service).
- add play, shuffle and offline buttons on album details, playlist details and artist details screens.

### internal notes

- upload r8 mapping file and native debug symbols in release pipeline.

## 2.36.5+77

### user release notes

- deployment streamlining.

### internal notes

- add aliyun maven mirrors as primary repository source in ci to bypass kotlin compiler cdn 504 errors.

## 2.36.4+76

### user release notes

- deployment streamlining.

### internal notes

- pre-download and sha-256 verify gradle 9.3.1 distribution to bypass services.gradle.org gateway timeout.

## 2.36.3+75

### user release notes

- deployment streamlining.

### internal notes

- use gradle mirror and setup-gradle action to bypass services.gradle.org 504 gateway timeout.

## 2.36.2+74

### user release notes

- deployment streamlining.

### internal notes

- increase gradle wrapper network timeout and add download retries in release workflow.

## 2.36.1+73

### user release notes

- deployment streamlining.

### internal notes

- consolidate release workflows into unified environment promotion pipeline with github environment protection gates (`closed-testing`, `open-testing`, `production`).
- add fastlane promotion lanes for open testing (`promote_to_open`) and production (`promote_to_production`).
- remove obsolete `release:closed` script and dedicated closed release workflow.

## 2.36.1+72

### user release notes

- skipped by accident

## 2.36.0+71

### user release notes

- add a prompt to notify the user about broken downloads of v2 with option to delete them to reclaim space.
- add ui to customise home screen sections in settings screen.
- add ui to customise alternate urls in settings screen.

### internal notes

- route to initial sync (`/sync?initial=true`) upon detecting legacy-to-v2 migration.
- implement orphaned legacy cache cleanup on launch and in settings (`services/legacyCache.ts`).
- implement server connection management in settings with ping latency testing, active url switching, add, remove, and priority reordering (`services/connection.ts`).
- implement dynamic home screen section ordering and visibility in home screen and settings (`services/homeSections.ts`).
- add closed testing track promotion workflow and `npm run release:closed` script.

## 2.35.0+70

### user release notes

- upgrading from v1 keeps your server login and playback settings.

### internal notes

- add `legacy-prefs` native module for reading legacy flutter preferences (credentials + settings) at startup.
- add one-time migration of legacy flutter credentials into secure store, guarded by a `migration.complete` flag.
- run the full legacy migration at startup, before session restore.
- migrate legacy settings: auto-cache toggle/size, keep-playing-on-dismiss (inverted from `stop_playback_on_task_removed`), and home sections. pre-1.1.0 builds used `auto_download_*` names, which are read as a fallback. missing or invalid values keep the v2 defaults; `auto_save_offline_lru_evict` is ignored because v2 always evicts by lru.
- make the migration idempotent and failure-safe: both steps run in one pass, the completion flag is written last, write failures retry on the next launch, and unreadable legacy data logs and falls back to connect without wiping data. `migration.complete` now stores `2` so installs from the earlier credentials-only pass re-run the idempotent steps.
- add versioned sqlite schema migrations using `PRAGMA user_version` and an append-only migration list; pre-versioning databases upgrade through the `IF NOT EXISTS` initial schema.
- add tests for legacy preference shapes across `1.0.0`/`1.1.0`/`1.3.2`, settings mapping, migration orchestration, startup fallback, and schema versioning.

## 2.34.0+69

### user release notes

- ui tweaks to album listings across all screens.

### internal notes

- add universal album component:
  - library -> albums screen.
  - library -> artists screen.
  - search screen.
  - home screen sections.

## 2.33.0+68

### user release notes

- add playback speed options on music player page.
- add ui for pending scrobbles (wip).

### internal notes

- tweak ui styling for chips on search screen.

## 2.32.0+67

### user release notes

- add ui setting to toggle haptics.
- add search bar and sort controls to available offline library screen.
- add available offline filter chip on search screen.

### internal notes

- add searchCachedSongs db helper and integrate search bar and sort menu in available offline screen.
- add searchCachedAlbums and searchCachedArtists db helpers and integrate offline filter chip in search screen.

## 2.31.0+66

### user release notes

- add screen to display playback queue.

### internal notes

- add new component PlaybackQueueSongRow that extends SongRow.

## 2.30.0+65

### user release notes

- unified song list ui across all screens.
- song list now has context menu on long press and menu click with action items like, add to queue, play next etc.

### internal notes

- add menu item variant for cache button.

## 2.29.0+64

### user release notes

- update drag to seek support on music play page.

### internal notes

- add helpers and utils for toggling haptics.

## 2.28.0+63

### user release notes

- add recent searches to search page.
- remove all controls from mini player except play.

### internal notes

## 2.27.0+62

### user release notes

- add pull to refresh on the following screens: home (updated logic), library (all nested screens), sync
- change the icon on home screen for random albums and random tracks sections to shuffle.

### internal notes

## 2.26.0+61

### user release notes

- add navigation from music player to artist / albums page.
- add alternative urls inputs on connect screen.

### internal notes

- show connected url on stage 2 of connect screen and sync screen.
- add pingFastestServer function to select fastest server from all available urls, also acts as a check if atleast any 1 is connected.
- updates to android specific activity states.
- new permission ask on download for notifications.
- untrack changelog.json asset.
- migration for serverUrls in secure storage.

## 2.25.0+60

### user release notes

- add ui for library > artists > details.
- add pull to refresh feature in home page.

### internal notes

- after tapping on artist name on search page navigates to artist details page.
- add filter option in searchbar inside artists page to hide empty artist entries.

## 2.24.0+59

### user release notes

- add ui to display changelog in app.

### internal notes

- remove constants.json, changes to make constants have SSOT.
- update changelog format.
- add scripts to validate changelog, and perform validations before internal releases.
- update ci cd to trigger on git tags instead of flag from changelog.
- add script to have separate app for development environment (co-exist with app from releases).

## 2.23.0+58

### user release notes

- add random albums, newly added albums and recently released albums sections on homepage.

### internal notes

- ui tweaks.

## 2.22.2+57

### user release notes

- stabilise import / export profile functionality.

### internal notes

- update tests for export, import profile.

## 2.22.1+56

### user release notes

- fixes in import / export profile functionality.

### internal notes

- sync newly added settings to be exported during export, import profile.

## 2.22.0+55

### user release notes

- music player page redesign.
- move over sync stats to sync page.

### internal notes

- bug fixes and redesign library syncing.

## 2.21.2+54

### user release notes

- improve app stability.

### internal notes

- remove circular imports, add checks for mounts.

## 2.21.1+53

### user release notes

- bug fixes in shuffle mode.

## 2.21.0+52

### user release notes

- add shuffle mode.

## 2.20.1+51

### user release notes

- make home screen sections update more frequently.

### internal notes

- add refreshPlayStats function that syncs stats for recent and frequent album plays.

## 2.20.0+50

### user release notes

- add lyrics support.

### internal notes

- move bottom navigation in seperate component.

## 2.19.0+49

### user release notes

- move over sections from homepage to settings page.
- add most played, recently played albums and random tracks sections on homepage.

### internal notes

- refactor albums page be on root instead of inside library for streamlined navigation.

## 2.18.0+48

### user release notes

- experimental release.
- add click to open album art in music player page.

## 2.17.0+47

### user release notes

- add swipe to refresh in playlist details page.
- add sleep timer.

## 2.16.1+46

### user release notes

- bug fixes in bulk download.

## 2.16.0+45

### user release notes

- add search and sort options in library -> albums, library -> artists, library -> playlists.
- add "save to files" option for songs in music player page.
- add option to star songs and set ratings in music player page.

### internal notes

- bug fix in fetching album art.
- add utils for star / ratings.
- update test cases.

## 2.15.2+44

### user release notes

- display app version number on settings page.

## 2.15.1+43

### user release notes

- add offline scrobble queue.

### internal notes

- fixes in scrobble logic.

## 2.15.0+42

### user release notes

- add setting to continue playback when app is discarded. (default: false)
- fix repeat all mode not working.
- tapping on notification now opens the app.

### internal notes

- fixes in playback logic.
- better audio focus handling.
- add artwork caching for the notification service.
- move playback state from memory to sqlite.
- update test cases for playback.

## 2.14.1+41

### user release notes

- bug fixes in scrobble.

## 2.14.0+40

### user release notes

- implement universal search page.
- add fuzzy search.

### internal notes

- refactor search in library -> songs to use same functions as universal search page.

## 2.13.0+39

### user release notes

- add play icon on album and playlist details page.

### internal notes

- fixes in test audio.
- update test cases for playback.

## 2.12.0+38

### user release notes

- add visual indicators in album and playlist details page per song if available offline.
- playlists and albums now have option to bulk "make available offline" (incomplete).
- new download queue screen (incomplete).
- add settings for scrobble section.
- update scrobble logic.

### internal notes

- add option to the cacheButton with mini variant to hide if uncached.
- new BulkSongCacheButton reusable component.
- update the icon for temporary available offline.
- add tests for cache-related services.

## 2.11.0+37

### user release notes

- ui tweaks on all pages.
- bug fixes in logout functionality.
- implement auto caching songs.
- add settings to set limit or stop auto caching.
- add new section in library to list "available offline songs".

### internal notes

- add test cases for all services.

## 2.10.0+36

### user release notes

- update ui for connect screen stage 2.
- add "new to navidrome?" section on connect screen.
- add learn more page.
- add demo mode.

## 2.9.0+35

### user release notes

- update ui for connect screen.
- add import profile functionality on connect screen.

### internal notes

- make changes to audio playback foreground service to fix ANR.
- add test cases for import and export.

## 2.8.0+34

### user release notes

- move logout to settings page.
- add export button in settings page.
- manually cache songs on music player page (and remove from cache).
- playing songs from cache and steam will have different colors in the music players.

### internal notes

- add seperate reusable component for cacheButton with mini variant.
- add layout file for auth group to fix warnings.
- player service now looks for cached songs to play from file instead of steam if available.
- cacheButton component has a progress bar for cache progress with cancel button.
- cacheButton component when manually cached will allow to remove the song from cache.
- add a switchToRemoteStream function if any playback error occurs while playing a cached file.
- add test cases for player and caching.

## 2.7.0+33

### user release notes

- add unit test cases.
- add in app player.

## 2.6.1+32

### user release notes

- add loading bar before opening library sub screens.

## 2.6.0+31

### user release notes

- add in app mini player.

## 2.5.0+30

### user release notes

- bug fixes in audio-playback module.
- add utils for repeat modes.
- add AudioPlaybackService that enables audio to play for more than 3 mins in the background.

## 2.4.0+29

### user release notes

- add util for getPlaylists and getPlaylistDetails.
- add db table for playlists.
- add playlists button, list playlists page and playlist details page in library.
- navigation bug fix for home screen.
- add native audio playback module.
- remove expo-audio dependency.

## 2.3.0+28

### user release notes

- add album details page in library.
- add test sound button on homepage.
- add util and display for active default audio device on homepage.

## 2.2.0+27

### user release notes

- start adding playback queue for songs.

## 2.1.0+26

### user release notes

- add scrobble util and integrate it to song play.

## 2.0.0+25

### user release notes

- complete app reset.

## 1.3.2+24

### user release notes

- remove extra sentry logs.
- improve checks for no internet.

## 1.3.1+23

### user release notes

- remove alternative server urls from connect page and add them to settings.
- add test option to server urls in settings page.

## 1.3.0+22

### user release notes

- add option for alternative server urls for fall back

## 1.2.0+21

### user release notes

- add support for random albums, newly added releases, recently released sections to homepage.
- add font selector.
- improve app crash and bug reporting.
- add sleep timer feature in music player page.
- add help page.
- update behavior of next and previous buttons on repeat 1 track mode.
- connect page:
  - clear icon in server url re-adds https prefix.
  - update layout and spacing.
  - add autofill support for password managers.

## 1.1.0+20

### user release notes

- swipe up on music player page to see current song queue.
- redesign library page.
- bug fix: album art on music player page now correctly matches the current song.
- integrate material 3 expressive navigation bar, buttons, sliders, pull-to-refresh, and loading indicators.

## 1.0.0+19

### user release notes

- bug fix: fix issue when tapping play twice on an track, player would skip the song.
- bug fix: mini player now in sync with current playing song.
- redesign homepage for offline mode.
- bug fix: offline / no internet banner UI fixes.
- bug fix: no internet now does not auto toggle offline mode.
- redesign sync page for offline mode.

### internal notes

- bug fix: playback sync issue when app goes in background and brought back to foreground no longer interrupts playback.
- bug fix: prevent play and download buttons from overlapping back button on scroll in album, playlist, and artist details pages.

## 1.0.0+18

### user release notes

- add option to quick view lyrics if available.
- rename download songs to save offline across the app.
- add actual "download song" option in music player page to save songs in file system.

## 1.0.0+17

### user release notes

- update whats new widget to show previous release notes.
- add close icon on lyrics page.

## 1.0.0+16

### user release notes

- fix bug that autoplays music on startup.

## 1.0.0+15

### user release notes

- fix logout functionality.
- save lyrics offline on saving songs offline.
- add custom multi-tap detection for media buttons (earphone double/triple taps).
- no internet and offline mode are now separate states.

## 1.0.0+14

### user release notes

- add list of songs being played on other devices in the sync page. (experimental).
- add support to reorder and hide sections in home page.
- implement fuzzy search across the app.
- add recently played albums section to the homepage.

## 1.0.0+13

### user release notes

- add padding bottom to settings page.
- simplify settings by moving common options into submenus (offline saves and advanced).
- update default: 'stop playback on task removal' is now on by default.
- make the version number in settings page clickable to show changelog.
- add a placeholder sync page to explore cross-device playback synchronization.

## 1.0.0+12

### user release notes

- minor improvement in animation in player and mini player again.
- remove artist navigation through chips on all places expect music player.

## 1.0.0+11

### user release notes

- bug fix: stop music play on log out.
- cache network images and other performance tweaks.
- remove offline mode from profile exports.
- add auto-save offline played songs with configurable storage cap and lru eviction (both on by default).
- bug fix: prevent playback from stopping on unlock after a song transition while locked.

## 1.0.0+10

### user release notes

- minor improvement in animation in player and mini player.
- add links for artist and albums in multiple places.
- add play button in artists page.
- fix padding of play button in album and playlists page.

## 1.0.0+9

### user release notes

- add lyrics page and integrate lrclib.
- add artists page in library.
- add demo mode for google play review.
- integrate sentry for error tracking and performance monitoring.
- update button placement in player page.

## 1.0.0+8

### user release notes

- add universal search tab.
- fix navigation issues within application.
- add like and rating options in media player.
- start doing swipe gestures on player page.

## 1.0.0+7

### user release notes

- add import / export server config.
- add version number in settings

## 1.0.0+6

### user release notes

- update icons.
- update connect screen.

## 1.0.0+5

### user release notes

- add song queue screen.
- add shuffle and repeat functionality.

## 1.0.0+4

### user release notes

- add controls to miniplayer.
- make media player page sizing dynamic.

## 1.0.0+3

### user release notes

- add settings toggle to stop playback on discarding bg task.

## 1.0.0+2

### user release notes

- add sorting options

## 1.0.0+1

### user release notes

- initial project commit
