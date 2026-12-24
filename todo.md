# todo

status: `[ ]` todo · `[/]` in progress · `[x]` done

## library & playlists

- [ ] **universal entity components & deep linking across the app** (`ui-2`)
  - **context:** entities (songs, albums, artists, playlists) share tap-to-play/open, standard text overflow/a11y, and a 3-dot / long-press context menu.
  - **task:**
    - [x] audit & surface mapping
    - [x] mini-player streamlining
    - [x] universal song row + context menu
    - [x] universal album components (`<AlbumRow />` / `<AlbumCard />`) across library, search, home, artist detail
    - [x] universal artist & playlist rows (`<ArtistRow />` / `<PlaylistRow />`) across library and search
    - [/] specialized song list extensibility for download queue and pending scrobbles

- [x] **playlist management & mutations** (`lib-1`)
  - **context:** only read paths exist (`getPlaylists`, `getPlaylist`). there is no create/update/delete api or ui.
  - **task:**
    - [x] create new playlist dialog.
    - [x] "add to playlist" from song menus across player and library.
    - [x] skip duplicates option in "add to playlist" / "add songs" checklists (surface already-present indicator once `lib-2` playlist track caching lands).
    - [x] remove songs from a playlist.
    - [x] reorder songs within a playlist (`updatePlaylist`).
    - [x] edit playlist metadata (`name`, `comment`, `public` visibility) in edit playlist screen.
    - [x] delete playlist.

- [x] **playlist details local caching** (`lib-2`)
  - **context:** [`app/(main)/library/playlist/[id].tsx`](<./app/(main)/library/playlist/[id].tsx>) fetches songs from the network on every open.
  - **task:** persist playlist songs into sqlite during sync and cache on demand so details open instantly and browse offline.

- [ ] **audit & placement of cache button** (`lib-4`)
  - **task:** document every surface where the "make available offline" button should appear (song rows, album, playlist, artist, player, search) and implement the missing placements.

- [ ] **smart playlist creation & modifications** (`lib-5`)
  - **context:** smart playlists dynamically generate track lists based on customizable criteria (e.g. rating, play count, genre, release year, recently added, unplayed). navidrome supports rule-based smart playlists, and local sqlite enables instant query evaluation.
  - **task:**
    - design a smart playlist builder dialog / screen with rule selectors (criteria: genre, artist, rating, year, play count, last played, duration, limit, sort order).
    - support editing and updating rules for existing smart playlists.
    - provide live preview of matching tracks as rules are adjusted.
    - evaluate queries against local sqlite database for instant offline-capable playback.

## offline & network

- [x] **offline user experience & state transitions** (`off-5`)
  - **task:**
    - mid-stream interruption: pause gracefully with retry or skip to the next cached song.
    - visually differentiate cached vs uncached content while offline.
    - queue offline mutations (star, rating, scrobbles, playlist additions) and replay on reconnect.
    - pause in-flight downloads cleanly on connection drop and resume automatically.
    - reconnect, ping fallback urls, and flush queues without interrupting playback.

- [x] **global offline mode toggle** (`off-10`)
  - **context:** v1 featured a global "offline mode" toggle in settings and in a top banner. when active, the entire application (home sections, library lists, search) filtered to show only saved offline / cached content, distinct from the transient "no internet" state.
  - **task:** add a global offline mode switch in `app/(main)/settings.tsx` and an offline indicator banner, persist state, and filter home, library screens, and search results to cached media when active.

- [ ] **storage breakdown & cache management screen** (`off-6`)
  - **task:** show disk usage by manual downloads, auto-cache, artwork, and database. sort by artist/album. bulk prune/delete.

- [ ] **storage breakdown actions**
  - **context:** the storage breakdown section in [`app/(main)/settings.tsx`](<./app/(main)/settings.tsx>) is currently display-only.
  - **task:** add user-triggered actions to clear cached songs, clear artwork, clear temporary files, and remove all downloads.

- [x] **startup sweep of stale `.tmp` files**
  - **task:** sweep stale `.tmp` files in `manual-cache`, `auto-cache`, and `cover-cache` at startup only when older than a safe age threshold and not belonging to an active download.

- [x] **align js and native cover-art filename encoding & `.tmp` handling**
  - **context:** [`services/coverArtCache.ts`](./services/coverArtCache.ts) and [`AudioPlaybackService.kt`](./modules/audio-playback/android/src/main/java/expo/modules/audioplayback/AudioPlaybackService.kt) both write to `filesDir/cover-cache`.
  - **task:** verified that js and kotlin filename encoding match and android `renameTo` replaces an existing file atomically; no action needed.

- [x] **image cache disk size cap**
  - **context:** `expo-image` (`ExpoImageAppGlideModule`) and `Glide` share `cacheDir/image_manager_disk_cache` using Glide's default `InternalCacheDiskCacheFactory` cap of 250 MiB.
  - **task:** audited default cap (250 MiB, bounded and OS-evictable); overriding it requires patching `expo-image`'s `AppGlideModule`, so keeping the 250 MiB default.

- [x] **refresh expo-image cache on force sync** (`off-11`)
  - **context:** [`client_app_sync(true)`](./services/api.ts) triggered by `force sync` in [`app/(main)/sync.tsx`](<./app/(main)/sync.tsx>) does not currently call `Image.clearDiskCache()` or `Image.clearMemoryCache()`, so updated server artwork may stay stale.
  - **task:** clear `expo-image` disk and memory caches (and re-fetch any locally cached offline artwork) when running a force sync.

- [/] **auto fallback / failover on transport failures** (`net-1`)
  - **context:** alternate server urls are stored and pinged on connect, but runtime requests still target the active url only.
  - **task:** wrap request building so transport failures retry the next candidate url, update the active url on success, and debounce flapping. manual control is tracked as `net-2`.

## settings & ui

- [ ] **customisable notification actions** (`ui-6`)
  - **task:** allow users to customise the media notification action buttons in settings and apply them in the native playback service.

- [ ] **customise chips in music player page** (`ui-7`)
  - **task:** allow users to customise which action/info chips are shown and their order on the music player screen.

- [x] **tap-to-expand artwork audit across the app** (`ui-8`)
  - **task:** audit all artwork surfaces across the app (album, artist, playlist, player, etc.) and ensure tap-to-expand via `ModalArtViewer` works consistently.

- [x] **fix test audio button in settings**
  - **task:** investigate and fix the test audio button in `app/(main)/settings.tsx`.

- [ ] **navidrome server & client version compatibility notice**
  - **task:** surface the connected navidrome server version and notify users when an older server version lacks support for features (e.g. smart playlist detection in `0.60.2+`).

## security

- [x] **backup export credentials disclosure** (`sec-1`)
  - **context:** [`services/backup.ts`](./services/backup.ts) writes server passwords in plaintext to exported json.
  - **task:** add a warning/disclosure during export. passphrase encryption is tracked as `sec-2`.

- [ ] **backup profile credentials encryption** (`sec-2`)
  - **task:** optional passphrase-based encryption for exported profiles. `sec-1` provides the disclosure.

- [x] **move non-secret settings out of securestore**
  - **context:** non-secret preferences (`home_sections`, `last_seen_version_code`, `legacy_cache_prompt_dismissed`, `legacy_cache_cleared_bytes`, and `stop_playback_on_task_removed`) were previously stored in `expo-secure-store`.
  - **task:** migrated those keys into sqlite `sync_meta` via a one-time migration (`services/migration/secureStoreSettings.ts`) run before `checkVersionCodeUpdate()` and `cleanupLegacyCache()`, leaving only credentials (`serverUrl`, `username`, `password`, `serverUrls`, `labels`, `subsonicVersion`) in secure store. updated [`services/backup.ts`](./services/backup.ts) export/import (preserving compatibility with older backups), [`app/(auth)/connect.tsx`](./app/(auth)/connect.tsx), [`services/homeSections.ts`](./services/homeSections.ts), [`services/session.ts`](./services/session.ts), [`app/_layout.tsx`](./app/_layout.tsx), and `services/migration/settings.ts`. note: `clearDatabase()` wipes all of `sync_meta` on logout, so `last_seen_version_code` resetting on logout (re-showing the "what's new" modal when `serverUrl` is set) is accepted for now.

- [ ] **evaluate mirroring `stop_playback_on_task_removed` in native sharedpreferences**
  - **context:** there are currently no native kotlin/java references to `stop_playback_on_task_removed` or `keep_playing_on_app_dismissed` in `android/` or `modules/` (only the v1 read key `flutter.stop_playback_on_task_removed` in `modules/legacy-prefs/index.ts`). in v1 it lived in `FlutterSharedPreferences`; in v2 it now lives in sqlite `sync_meta` alongside the inverted `keep_playing_on_app_dismissed` key.
  - **task:** evaluate whether the native playback service (e.g. `onTaskRemoved`) needs direct `SharedPreferences` access to `stop_playback_on_task_removed`. if implemented, write/mirror the value on setting update, profile import, and v1 migration, and reset/clear the mirrored native value in `logout()` (`services/session.ts`).

## architecture & code health

- [ ] **shared entity context sheet** (`ui-3`)
  - **task:** deduplicate `SongContextMenuModal`, `AlbumContextMenuModal`, `ArtistContextMenuModal`, and `PlaylistContextMenuModal` into one configurable sheet. requires all four context menus to exist.

- [ ] **decomposition of monoliths** (`eng-2`)
  - **context:** [`services/db.ts`](./services/db.ts) is ~1,200 lines and [`app/player.tsx`](./app/player.tsx) is ~900 lines.
  - **task:** split the database into domain repositories and extract player sub-components into dedicated modules.

- [ ] **performance & render optimization** (`eng-3`)
  - **task:** profile list rendering (`getItemLayout`, window size, memoization), tune `expo-image` cache, reduce re-renders from player and download progress, and evaluate virtualized drag-and-drop for `DraggableList` on large playlists (hundreds of tracks) since it currently renders all rows inside a `ScrollView`.

- [ ] **in-app event log viewer & export** (`dbg-1`)
  - **context:** v1 provided a dedicated event log screen (`event_log_page.dart`) displaying timestamped log entries across `debug`, `info`, `warning`, and `error` levels, formatted stack traces, level filtering, and one-tap copy/share to clipboard. currently play vitals only surfaces native crashes and anrs.
  - **task:** maintain a bounded ring buffer of events, network diagnostics, and js errors in sqlite, create an in-app event log viewer screen with search and level filters, allow copying formatted logs to clipboard, and expose "view event log" and "export debug logs" in settings. also log bulk-operation failures (e.g. partial/failed playlist additions) with item details so error snackbars can direct users to logs.

## release & testing

- [ ] **f-droid release pipeline** (`ci-5`)
  - **task:** set up reproducible builds, fastlane metadata, and an automated pipeline to publish releases to f-droid.

- [ ] **store listing & compliance** (`store-1`)
  - **task:** update the play store listing (description, screenshots, feature graphic), data safety form, and content rating. confirm [`privacy_policy.html`](./privacy_policy.html) is published.

- [ ] **final privacy & data-safety review** (`store-3`)
  - **task:** re-check the data safety form against the shipped build (network calls, local storage, exports) and confirm the privacy policy covers everything.

- [ ] **staged rollout** (`rel-1`)
  - **task:** roll out 10% → 50% → 100% while monitoring vitals and crash reports.

## ongoing

- [ ] **continuous ui/ux refinements** (`eng-5`)
  - **task:** haptics, spacing, typography, dark-mode contrast, route animations, and touch targets.

- [ ] **silent exception swallowing audit** (`eng-1`)
  - **task:** replace empty `catch { }` blocks across services with structured `console.error` logging. apply incrementally when the affected files are modified.

- [ ] **ongoing profile export & import settings audit** (`eng-6`)
  - **context:** as new settings are added, [`services/backup.ts`](./services/backup.ts) needs to stay in sync so newly introduced preferences are exported and restored.
  - **task:** regularly audit all persisted app settings and ensure any new options are included in profile export/import with safe defaults.

## future

- [ ] **local network server auto-discovery (mdns / ssdp)** (`future-1`)
- [ ] **shareable guest song links (`createShare`)** (`future-2`)
- [ ] **cross-device now playing queue takeover & remote control** (`future-3`)
  - **context:** v1 included an experimental cross-device session viewer (`sync_page.dart`) that periodically polled `getNowPlaying()`, identified active sessions for the same user on other clients (web, desktop, or mobile), and displayed the active track, artist, and player name. tapping a session fetched `getPlayQueue()` and `positionMs` (OpenSubsonic extension) to immediately adopt that remote queue and seek to the active position locally.
  - **task:** build a session viewer to discover active sessions on other clients for the current account, adopt remote queues and position timestamps via the Subsonic API for seamless playback handover, and expand into full remote playback control.
- [ ] **synchronized group listening ("jam" sessions)** (`future-4`)
- [ ] **server statistics & analytics dashboard** (`future-5`)
- [ ] **pre auto-caching of next song** (`future-6`)
  - **consideration:** evaluate pre auto-caching the upcoming queue track during active playback or exoplayer pre-buffering while respecting wi-fi restrictions and cache size limits.
- [ ] **pinned section on home screen** (`future-7`)
  - **task:** add a pinned section on the home page with context menu actions ("pin to home" / "unpin from home") across album, track, playlist, and artist entities.
- [ ] **generate & export wrapped-style listening recap** (`future-8`)
  - **context:** standard subsonic and opensubsonic apis only expose cumulative `playCount` and the single latest `played` timestamp, with no endpoint for timestamped play history. to keep the server as the single source of truth across multi-client/multi-device setups (rather than maintaining local-only play logs), time-split recaps require querying navidrome's native api v1 scrobble history (introduced in `v0.64.0+`, with server-side history recorded from `v0.59.0+`). navidrome api v1 is currently marked work-in-progress / unstable (openapi spec at `/api/v1/openapi.json`) and uses separate auth (`POST /auth/login` with rotating jwt via `x-nd-authorization: Bearer <token>`).
  - **task:** once navidrome api v1 stabilizes (or behind a `v0.64.0+` server version gate), authenticate against the native api, fetch timestamped scrobble history into a refreshable sqlite query cache for sql aggregation (top artists, albums, tracks, genres, listening time, time-split breakdowns), and export shareable recap cards/images (e.g. via `react-native-view-shot` + `expo-sharing`).
- [ ] **incremental / delta library sync** (`future-9`)
  - **context:** [`client_app_sync()`](./services/api.ts) already uses `getScanStatus` (`lastScan`) to skip syncs when no scan has occurred and `playlist.changed` for incremental playlists, but falls back to paging the full library via `search3` when `lastScan` changes. standard subsonic/opensubsonic apis lack an `updatedAt` / `since` filter and deletion tombstones (`getAlbumList2?type=newest` sorts by `created`, which misses metadata/tag edits and deletions). navidrome's native api v1 (`/api/v1/releases`, `/api/v1/tracks`, `/api/v1/capabilities`, openapi spec at `/api/v1/openapi.json`) supports `filter`, `sort`, `updatedAt`/`createdAt` timestamps, and `filter=missing:true`, but is currently alpha/experimental and disabled by default (`DevAPIv1`), and uses bearer auth instead of subsonic auth.
  - **task:** once navidrome api v1 stabilizes and is enabled by default, probe `/api/v1/capabilities` and use `/api/v1/releases` + `/api/v1/tracks` filtered/sorted by `updatedAt` (plus `missing:true` / count checks for deletions) as a delta sync fast-path, keeping the full subsonic `search3` staging sync as fallback for older servers.
