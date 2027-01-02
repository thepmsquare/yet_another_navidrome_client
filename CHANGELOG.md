# changelog

## unreleased

### user release notes

- improve player and queue accessibility.
- improve detail-page accessibility and playlist edit feedback.
- improve home-screen heading hierarchy, loading feedback, and recovery when all sections are hidden.
- improve navigation and player accessibility, respect reduced-motion settings, and keep snackbars clear of playback controls.
- validate connection URLs and credentials with accessible field feedback; announce onboarding progress and honor reduced-motion preferences.

### internal notes

- expose selection, switch values, sync status, expandable log details, and storage progress to assistive technology.
- expose queue section and history states, label buffering feedback, and improve playback modal and control announcements.
- expose detail-page headings and stateful controls to assistive technology, and label playlist edit controls consistently.
- add Material-styled empty states, clearer browsing control labels, and accessible artist filters; raise shared list-row touch heights.
- expose home and section headings to assistive technology, add a loading state for section preferences, and label visibility controls.
- add explicit lowercase navigation accessibility labels and modal focus handling; align offline actions with 48dp target guidance and theme the loading surface.
- position global snackbars above measured bottom controls and correct app layout/shape token documentation.
- add URL validation, inline auth-field errors, progress announcements, and learn-more heading semantics.

## 2.50.0+102

### user release notes

- add remove from playlist option in track menus while editing a playlist.
- add in-app event log viewer and debug log export in settings.
- fix offline actions table on upgraded installs and avoid unnecessary cache downloads while offline.

### internal notes

- pass optional removal callback through `SongRow` and `SongContextMenuModal` with test coverage.
- migrate non-secret preferences from secure store into sqlite `sync_meta` with a one-time migration and update backup/settings/auth callers.
- add sqlite `event_logs` ring buffer, event log service (redaction, global js error handler, formatting, export), viewer screen (with bottom nav and mini-player clearance), and settings diagnostics card; wire logging into js services and native audio-playback (drained on cold start and resume), with tests.
- add incremental migration for `pending_mutations` so existing databases create the table on upgrade.
- replace silent `catch` blocks across core services with structured logging while keeping high-frequency and expected fallback paths low-noise.
- guard cache-to-remote fallback in player against network errors, avoid overwriting `isFromCache` for non-active queue items, and skip background auto-caching while offline.

## 2.49.0+101

### user release notes

- add offline mode toggle in settings, offline banner, and dimmed unavailable items.
- auto-switch server urls on network drops and pause/resume downloads cleanly.
- recover mid-stream drops with retry or skip to the next cached track.
- queue favorites, ratings, and playlist additions offline in pending actions.

### internal notes

- extend native download module with network state and transport-change events (`wifi`, `cellular`, `other`, `none`).
- add ping timeouts, connectivity manager, offline context, and offline banner with cached-only library filtering and dimmed unavailable rows.
- add connection failover snackbar and foreground recovery backoff.
- add `pending_mutations` table and mutation queue with optimistic updates and reconnect auto-flush, generalizing scrobbles into pending actions.
- add mid-stream error recovery and queue uri refresh on failover, plus download queue pause/resume on offline drops.

## 2.48.0+100

### user release notes

- warn before exporting a backup that server passwords are saved in plaintext.
- add play and shuffle controls to the offline, tracks, and favorites screens.

### internal notes

- gate profile export behind a confirmation dialog with a plaintext notice in settings.
- add startup cleanup for stale temp files in cache directories.
- enable cache button row below sort controls on offline, tracks, and favorites screens.
- add shared `ConfirmDialog` component and replace native alert dialogs across ui screens.

## 2.47.1+99

### user release notes

- restore repeat mode and shuffle state when reopening the app.
- display the navidrome server version in settings when reported by the server.

## 2.47.0+98

### user release notes

- see how much space the app and downloaded music use in settings.
- remove unused phone storage permissions so the app asks for less access.

### internal notes

- add native storage stats module, breakdown service, and settings ui section.
- strip merged read/write external storage permissions via config plugin.
- fix settings test mocks and bottom bar effect dependencies.

## 2.46.2+97

### user release notes

- tap album, artist, and playlist cover art to view it full screen.
- load full-resolution artwork in the background on player and detail screens.
- fix test audio button not playing sound in release builds.

### internal notes

- wire `ModalArtViewer` into album, artist, and playlist detail screens and guard missing urls in player.
- introduce tiered artwork sizes and progressive background upgrades from medium to native resolution.
- fix raw resource playback and promise settlement in native audio test sound.

## 2.46.1+96

### user release notes

- reset to the first track (paused) after the queue ends.
- update mini player immediately on app resume and fix missing downloaded tracks after resume.
- fix duplicate scrobbles after background playback and stale track info when removing the playing song.
- refresh the playlists list immediately after editing a playlist.

### internal notes

- seek to first track on queue end and suppress duplicate now-playing pings shortly after.
- reconcile pending native auto-cache tracks before state sync and pass song suffix to native items.
- dedupe background completed-track scrobbles and reset track/scrobble state on queue removal.
- reload playlists on focus and update cached playlist count/duration on edit.

## 2.46.0+95

### user release notes

- add skip duplicates option and already-in-playlist indicators when adding tracks.
- allow editing empty and single-track playlists.
- save playlist tracks locally for faster opening and offline browsing.
- add delete playlist confirmation in the playlist menu and edit screen.
- allow editing playlist name, description, and visibility.
- refresh cover art on force sync and improve artwork saving during offline downloads.

### internal notes

- add duplicate skipping and presence indicators to playlist selection modals with db lookup helpers.
- remove minimum track count guard from playlist editing.
- add `playlist_songs` table with atomic sync/staging and on-demand caching.
- add playlist deletion api/db helpers and owner-gated confirmation dialogs.
- support playlist metadata editing with dirty-state tracking and local upsert.
- clear image caches on force sync/logout, validate refreshed covers atomically, and unify notification artwork caching.

## 2.45.0+94

### user release notes

- add create playlist dialog in the playlists screen and "add to playlist" sheet.
- fix mini player sometimes disappearing after backgrounding or navigating back.
- fix library sync not removing deleted tracks, albums, artists, and playlists.

### internal notes

- add `createPlaylist` api helper and `CreatePlaylistDialog` wired into playlists and add-to-playlist ui.
- preserve bottom bar height across unmounts, notify listeners on session resume, and guard mini player swipe bounds.
- switch library sync to temp staging tables with atomic swap, scan-drift guards, and cache pruning for deleted tracks.

## 2.44.0+93

### user release notes

- smoother drag-to-reorder in the playback queue and home sections.
- add smart playlist indicator and edit option in the playlist menu.
- add "add to playlist" checklist in track menus and the music player.
- add edit playlist screen (wip) to reorder, add, and remove tracks.
- fix android notification issues with the last track and repeat mode icon.

### internal notes

- add reusable `DraggableList` component and optional left drag-handle slot in `SongRow`.
- persist OpenSubsonic `readOnly` and `validUntil` fields and block editing smart playlists.
- add `updatePlaylist`, reorder diffing, and batched `addSongToPlaylists` api helpers.
- add `AddToPlaylistModal`, `AddSongsToPlaylistModal`, and `PlaylistEditScreen` with unsaved-changes guard.

## 2.43.1+92

### user release notes

- fix empty music player notification showing on app startup.
- improve android app size and edge-to-edge styling.

### internal notes

- add config plugins for r8 optimization/resource shrinking and android 15 edge-to-edge styles.
- remove unused `expo-status-bar` plugin from app config.

## 2.43.0+91

### user release notes

- add font family selector in settings.
- automatically clear incompatible legacy offline downloads with a one-time notice.
- rename app to "yet another navidrome client".

### internal notes

- load google fonts dynamically, persist `font_family` in `sync_meta`, and include it in backup export/import.
- add legacy downloads modal, defer startup modals past sync/changelog, and auto-clean legacy cache.
- rebrand display name, connect screen, constants, repo url, docs, and privacy policy.

## 2.42.0+90

### user release notes

- swipe left or right on player artwork to switch tracks.
- drag up from mini player to expand the player, and drag down to collapse.
- swipe up from the player to open the playback queue sheet.
- fix tap-to-expand artwork viewer and refine bottom bar spacing.

### internal notes

- add gesture-driven horizontal track switching on player artwork with spring transitions and auto-play.
- add root expandable player overlay context for continuous drag-to-expand/collapse transitions.
- add swipe-up/down queue sheet transition and refactor `ModalArtViewer` onto `react-native-paper` modal with back handling.

## 2.41.0+89

### user release notes

- gradually fade out volume during the last 30 seconds of the sleep timer.
- unified artist and playlist rows with options menus across library and search.
- swipe left or right on the mini player to change tracks.

### internal notes

- ramp exoplayer volume down in the last 30s of duration sleep timers and restore on cancel/finish.
- add `ArtistRow`, `PlaylistRow`, and their context menus across artists, playlists, favorites, and search.
- add horizontal pan gestures on mini player track info and align surface elevation.

## 2.40.0+88

### user release notes

- run library sync in the background with a progress notification.
- add "download over wi-fi only" toggle to pause downloads on cellular.
- enable gapless playback across the queue.
- fix player visuals getting stuck on the previous track after resuming.
- improve background scrobbling, sleep timer, and automatic offline saving.

### internal notes

- attach library sync to an android foreground service with wake lock, progress updates, and cancel support.
- add native connectivity listener to pause/resume downloads based on wi-fi state.
- move full playlist queue operations and state sync onto native exoplayer with gapless transitions.
- avoid interrupting active streams when cache downloads finish and reconcile state on foreground resume.
- record completed tracks natively for retroactive scrobbling and move sleep timer scheduling to native handler/alarm manager.
- trigger background auto-caching on native track transitions and reconcile with js on resume/cold start.

## 2.39.0+87

### user release notes

- rename "song(s)" to "track(s)" across the app.
- add favorites screen in library.

### internal notes

- update user-facing terminology from song to track while keeping internal schemas and routes unchanged.
- add favorites screen with filter chips for tracks, albums, and artists plus search/sort db helpers.

## 2.38.4+86

### user release notes

- replace alert popups with dismissible snackbars.

### internal notes

- migrate non-destructive alerts across auth, scrobbles, settings, and root layout to global snackbars.
- publish github releases with changelog notes and apk assets on open testing promotion.

## 2.38.3+85

### user release notes

- save album artwork for offline cached tracks.
- show a dismissible offline notice when attempting actions that require internet.

### internal notes

- persist and resolve cached cover art locally with cleanup when the last referencing track is removed.
- add global snackbar emitter and handle network/playback failures with non-blocking offline feedback.

## 2.38.2+84

### user release notes

- fix resuming playback from the mini player after dismissing the media notification.

### internal notes

- emit playback-stopped event from native module when service stops and preserve position so play reloads cleanly.
- ensure exoplayer prepares when idle on play.

## 2.38.1+83

### user release notes

- fix audio focus ducking and phone call resume regression.

### internal notes

- revert custom audio focus listener to restore exoplayer default focus handling.

## 2.38.0+82

### user release notes

- lower volume or pause during notifications and calls, then resume automatically.

### internal notes

- handle transient vs exclusive audio focus loss in native playback service (duck to 20% or pause and resume).

## 2.37.3+81

### user release notes

- release and build pipeline improvements.

### internal notes

- add build caching across ci runs.

## 2.37.2+80

### user release notes

- release and build pipeline improvements.

### internal notes

- restore official maven repositories as primary in ci with mirror fallback to avoid 502 errors.

## 2.37.1+79

### user release notes

- release and build pipeline improvements.

### internal notes

- generate universal apk from signed aab, raise runner jvm heap, and switch debug symbols to `symbol_table`.

## 2.37.0+78

### user release notes

- improve crash reporting.
- download tracks in the background.
- add play, shuffle, and offline buttons on album, playlist, and artist detail screens.

### internal notes

- upload r8 mapping and native debug symbols during release builds.

## 2.36.5+77

### user release notes

- release and build pipeline improvements.

### internal notes

- add maven mirror repos in ci to work around cdn 504 timeouts.

## 2.36.4+76

### user release notes

- release and build pipeline improvements.

### internal notes

- pre-download and verify gradle distribution in ci to avoid gateway timeouts.

## 2.36.3+75

### user release notes

- release and build pipeline improvements.

### internal notes

- use gradle mirror and setup-gradle action in ci to avoid gateway timeouts.

## 2.36.2+74

### user release notes

- release and build pipeline improvements.

### internal notes

- increase gradle wrapper network timeout and add download retries in release workflow.

## 2.36.1+73

### user release notes

- release and build pipeline improvements.

### internal notes

- consolidate release workflows into a unified environment promotion pipeline with fastlane lanes for open testing and production.
- remove obsolete closed-release script and workflow.

## 2.36.1+72

### user release notes

- no user-facing changes (version skipped during release).

## 2.36.0+71

### user release notes

- notify you about incompatible legacy downloads with an option to delete them and reclaim space.
- customize home screen sections in settings.
- manage alternate server urls in settings.

### internal notes

- route migrated users to initial sync and add orphaned legacy cache cleanup.
- add server url management in settings (ping latency, switch, add, remove, reorder).
- add dynamic home section ordering and visibility in home and settings.
- add closed testing promotion workflow.

## 2.35.0+70

### user release notes

- upgrading from v1 keeps your server login and playback settings.

### internal notes

- add native `legacy-prefs` module and one-time idempotent migration of v1 credentials and settings before session restore (with fallback defaults and retry on failure).
- introduce versioned sqlite schema migrations using `PRAGMA user_version`.
- add migration and schema versioning tests across legacy preference shapes.

## 2.34.0+69

### user release notes

- updated album listing design across all screens.

### internal notes

- adopt shared album card component across library, artist detail, search, and home sections.

## 2.33.0+68

### user release notes

- add playback speed options on the music player screen.
- add pending scrobbles screen (wip).

### internal notes

- refine chip styling on search screen.

## 2.32.0+67

### user release notes

- add haptics toggle in settings.
- add search and sort controls to the available offline screen.
- add available offline filter chip on search.

### internal notes

- add cached search db helpers and wire offline filtering into offline and search screens.

## 2.31.0+66

### user release notes

- add playback queue screen.

### internal notes

- add `PlaybackQueueSongRow` component extending `SongRow`.

## 2.30.0+65

### user release notes

- unified track list design across all screens.
- add long-press and menu actions (play next, add to queue, etc.) on track rows.

### internal notes

- add menu item variant for cache button.

## 2.29.0+64

### user release notes

- improve drag-to-seek on the music player screen.

### internal notes

- add haptics toggle helpers and utils.

## 2.28.0+63

### user release notes

- add recent searches to the search screen.
- keep only the play/pause control on the mini player.

## 2.27.0+62

### user release notes

- add pull to refresh on home, library screens, and sync.
- switch home random albums and tracks icons to shuffle.

### internal notes

- refine home pull-to-refresh logic.

## 2.26.0+61

### user release notes

- navigate from the music player to artist and album screens.
- add alternate server url inputs on the connect screen.
- show the connected server url during connect and sync.
- request notification permission when starting downloads.

### internal notes

- add `pingFastestServer` selection helper and `serverUrls` secure store migration.
- update android activity state handling and untrack generated `changelog.json`.

## 2.25.0+60

### user release notes

- add artist details screen in library.
- add pull to refresh on home.
- tap artist names on search to open artist details.
- add filter to hide empty artists on the artists screen.

## 2.24.0+59

### user release notes

- add in-app changelog viewer.

### internal notes

- consolidate constants as single source of truth.
- update changelog format, validation script, tag-based ci triggers, and side-by-side dev app setup.

## 2.23.0+58

### user release notes

- add random albums, newly added, and recently released sections on home.

### internal notes

- minor ui tweaks.

## 2.22.2+57

### user release notes

- improve stability of profile import and export.

### internal notes

- update backup import/export tests.

## 2.22.1+56

### user release notes

- fix issues with profile import and export.

### internal notes

- include newly added settings in profile backup export/import.

## 2.22.0+55

### user release notes

- redesign the music player screen.
- move sync stats to the sync screen.

### internal notes

- bug fixes and redesigned library syncing.

## 2.21.2+54

### user release notes

- improve app stability.

### internal notes

- remove circular imports and add mount guards.

## 2.21.1+53

### user release notes

- fix bugs in shuffle mode.

## 2.21.0+52

### user release notes

- add shuffle mode.

## 2.20.1+51

### user release notes

- update home screen sections more frequently.

### internal notes

- add `refreshPlayStats` helper to sync recent and frequent album play stats.

## 2.20.0+50

### user release notes

- add lyrics support.

### internal notes

- extract bottom navigation into a separate component.

## 2.19.0+49

### user release notes

- move settings access from home to the settings tab.
- add most played, recently played, and random tracks sections on home.

### internal notes

- move albums route to root for simpler navigation.

## 2.18.0+48

### user release notes

- experimental release.
- tap album art on the music player to open it larger.

## 2.17.0+47

### user release notes

- add pull to refresh on playlist details.
- add sleep timer.

## 2.16.1+46

### user release notes

- fix bugs in bulk downloads.

## 2.16.0+45

### user release notes

- add search and sort in albums, artists, and playlists.
- add "save to files" option in the music player.
- add favorite and rating controls in the music player.

### internal notes

- fix album art fetching, add star/rating helpers, and update tests.

## 2.15.2+44

### user release notes

- display app version number in settings.

## 2.15.1+43

### user release notes

- add offline scrobble queue.

### internal notes

- fix scrobble queue handling.

## 2.15.0+42

### user release notes

- add setting to keep playing when the app is swiped away (default: off).
- fix repeat all mode not working.
- tapping the media notification now opens the app.

### internal notes

- improve playback logic, audio focus handling, and notification artwork caching.
- persist playback state in sqlite instead of memory and update playback tests.

## 2.14.1+41

### user release notes

- fix scrobbling bugs.

## 2.14.0+40

### user release notes

- add universal search screen with fuzzy search.

### internal notes

- reuse universal search helpers in library tracks screen.

## 2.13.0+39

### user release notes

- add play button on album and playlist detail screens.

### internal notes

- fix test audio and update playback tests.

## 2.12.0+38

### user release notes

- show offline status indicators per track on album and playlist details.
- add bulk "make available offline" on albums and playlists (wip).
- add download queue screen (wip).
- add scrobble settings and improve scrobbling.

### internal notes

- add mini cache button variant that hides when uncached.
- add `BulkSongCacheButton` component, update temporary offline icon, and add cache tests.

## 2.11.0+37

### user release notes

- ui tweaks across screens and logout bug fixes.
- automatically save played tracks offline with configurable limit or disable toggle.
- add "available offline" section in library.

### internal notes

- add unit test coverage for core services.

## 2.10.0+36

### user release notes

- update connect screen layout.
- add "new to navidrome?" section and learn more screen.
- add demo mode.

## 2.9.0+35

### user release notes

- update connect screen layout.
- add import profile option on the connect screen.

### internal notes

- update audio playback foreground service to fix anrs.
- add import/export profile tests.

## 2.8.0+34

### user release notes

- move logout to settings and add profile export button.
- manually save tracks offline from the player (with progress, cancel, and remove options).
- use different colors in the player when streaming vs playing offline.

### internal notes

- add reusable cache button component and layout file for auth routes.
- prefer cached local files over remote streams and fall back to remote streaming on playback errors.
- add player and caching tests.

## 2.7.0+33

### user release notes

- add in-app music player.

### internal notes

- add initial unit test suite.

## 2.6.1+32

### user release notes

- show loading bar before opening library sub-screens.

## 2.6.0+31

### user release notes

- add in-app mini player.

## 2.5.0+30

### user release notes

- enable background audio playback beyond 3 minutes.

### internal notes

- fix bugs in native audio-playback module, add repeat mode helpers, and add `AudioPlaybackService`.

## 2.4.0+29

### user release notes

- add playlists list and playlist details screens in library.
- fix home screen navigation bug.

### internal notes

- add playlist api helpers and sqlite table.
- switch from `expo-audio` to native audio playback module.

## 2.3.0+28

### user release notes

- add album details screen in library.
- add test sound button and active audio output display on home.

### internal notes

- add helper for active default audio device.

## 2.2.0+27

### user release notes

- start adding playback queue support.

## 2.1.0+26

### user release notes

- scrobble played tracks to your server.

### internal notes

- add scrobble helper and wire into playback.

## 2.0.0+25

### user release notes

- complete app rewrite / reset.

## 1.3.2+24

### user release notes

- improve offline connection checks.

### internal notes

- remove extra sentry logs.

## 1.3.1+23

### user release notes

- move alternate server urls from connect screen to settings.
- add connection test option for server urls in settings.

## 1.3.0+22

### user release notes

- add alternate server urls for fallback.

## 1.2.0+21

### user release notes

- add random, newly added, and recently released sections on home.
- add font selector, sleep timer, and help page.
- improve crash and bug reporting.
- update next/previous behavior on repeat-one mode.
- refine connect screen layout, clear button behavior, and password manager autofill.

## 1.1.0+20

### user release notes

- swipe up on the music player to view the playback queue.
- redesign library screen with material 3 expressive components.
- fix album art not matching the current track in the player.

## 1.0.0+19

### user release notes

- fix skipping a track when tapping play twice.
- keep mini player in sync with the current track.
- redesign home and sync screens for offline mode and fix offline banner ui.
- stop treating no-internet as offline mode.
- fix playback desync when returning from the background.
- fix play and download buttons overlapping the back button when scrolling detail screens.

## 1.0.0+18

### user release notes

- add quick-view lyrics when available.
- rename "download songs" to "save offline" across the app.
- add "download song" option in the player to save tracks to device storage.

## 1.0.0+17

### user release notes

- show previous release notes in the what's new dialog.
- add close button on lyrics screen.

## 1.0.0+16

### user release notes

- fix music autoplaying on startup.

## 1.0.0+15

### user release notes

- fix logout functionality.
- save lyrics offline with downloaded tracks.
- add double/triple-tap detection for earphone media buttons.
- separate no-internet and offline mode states.

## 1.0.0+14

### user release notes

- add experimental list of tracks playing on other devices in the sync screen.
- reorder and hide home screen sections.
- add fuzzy search across the app.
- add recently played albums section on home.

## 1.0.0+13

### user release notes

- add bottom padding in settings and group options into submenus.
- default "stop playback when app is closed" to on.
- tap the version number in settings to view the changelog.
- add placeholder sync screen for future cross-device playback sync.

## 1.0.0+12

### user release notes

- minor player and mini player animation improvements.
- remove artist link chips outside the music player.

## 1.0.0+11

### user release notes

- stop playback on logout and prevent playback from stopping on unlock after a track change.
- automatically save played tracks offline with a configurable storage limit.
- cache images and improve overall performance.

### internal notes

- add lru eviction for auto-saved offline tracks.

## 1.0.0+10

### user release notes

- minor player and mini player animation improvements.
- add artist and album links across the app.
- add play button on artists screen and fix play button padding on album and playlist screens.

## 1.0.0+9

### user release notes

- add lyrics screen with lrclib support.
- add artists screen in library.
- update button layout in the music player.

### internal notes

- integrate sentry for error tracking and performance monitoring.
- add demo mode for google play review.

## 1.0.0+8

### user release notes

- add universal search tab and fix navigation issues.
- add favorite and rating options in the music player.
- start adding swipe gestures on the music player.

## 1.0.0+7

### user release notes

- add import and export for server config.
- show app version in settings.

## 1.0.0+6

### user release notes

- update icons and connect screen.

## 1.0.0+5

### user release notes

- add song queue screen with shuffle and repeat.

## 1.0.0+4

### user release notes

- add controls to mini player and improve player sizing.

## 1.0.0+3

### user release notes

- add setting to stop playback when the app is closed.

## 1.0.0+2

### user release notes

- add sorting options.

## 1.0.0+1

### user release notes

- first release.
