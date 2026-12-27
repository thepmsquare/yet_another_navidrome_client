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

- [ ] **audit & placement of cache button** (`lib-4`)
  - **task:** document every surface where the "make available offline" button should appear (song rows, album, playlist, artist, player, search) and implement the missing placements.

- [ ] **smart playlist creation & modifications** (`lib-5`)
  - **context:** smart playlists dynamically generate track lists based on customizable criteria (e.g. rating, play count, genre, release year, recently added, unplayed). navidrome supports rule-based smart playlists, and local sqlite enables instant query evaluation.
  - **task:**
    - design a smart playlist builder dialog / screen with rule selectors (criteria: genre, artist, rating, year, play count, last played, duration, limit, sort order).
    - support editing and updating rules for existing smart playlists.
    - provide live preview of matching tracks as rules are adjusted.
    - evaluate queries against local sqlite database for instant offline-capable playback.

- [ ] **multi-select & bulk actions** (`lib-6`)
  - **context:** allow selecting multiple tracks, albums, artists, and playlists across all surfaces that list them (library, search, album/artist/playlist detail, home, etc.) to perform bulk actions (e.g. add to queue, play next, add to playlist, make available offline / remove download, star/unstar, remove from playlist).
  - **task:**
    - add multi-select mode and a contextual bulk action bar across all list surfaces for tracks, albums, artists, and playlists.
    - support bulk actions appropriate for the selected entity type.
    - **hybrid selection (tbd):** decide how to handle mixed selections (e.g. tracks selected alongside artists/albums/playlists) — whether to disallow cross-type selection, switch/prompt, or resolve to common actions / flatten to tracks.

## offline & network

- [ ] **storage breakdown & cache management screen** (`off-6`)
  - **task:** show disk usage by manual downloads, auto-cache, artwork, and database. sort by artist/album. bulk prune/delete.

- [ ] **storage breakdown actions**
  - **context:** the storage breakdown section in [`app/(main)/settings.tsx`](<./app/(main)/settings.tsx>) is currently display-only.
  - **task:** add user-triggered actions to clear cached songs, clear artwork, clear temporary files, and remove all downloads.

- [/] **auto fallback / failover on transport failures** (`net-1`)
  - **context:** alternate server urls are stored and pinged on connect, but runtime requests still target the active url only.
  - **task:** wrap request building so transport failures retry the next candidate url, update the active url on success, and debounce flapping. manual control is tracked as `net-2`.

## settings & ui

- [ ] **customisable notification actions** (`ui-6`)
  - **task:** allow users to customise the media notification action buttons in settings and apply them in the native playback service.

- [ ] **customise chips in music player page** (`ui-7`)
  - **task:** allow users to customise which action/info chips are shown and their order on the music player screen.

- [ ] **navidrome server & client version compatibility notice**
  - **task:** surface the connected navidrome server version and notify users when an older server version lacks support for features (e.g. smart playlist detection in `0.60.2+`).

## security

- [ ] **backup profile credentials encryption** (`sec-2`)
  - **task:** optional passphrase-based encryption for exported profiles. `sec-1` provides the disclosure.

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
