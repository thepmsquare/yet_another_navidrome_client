import { z } from "zod";

export interface ServerCredentials {
  serverUrl: string;
  username: string;
  password: string;
}

export interface Search3Params {
  query: string;
  artistCount?: number;
  artistOffset?: number;
  albumCount?: number;
  albumOffset?: number;
  songCount?: number;
  songOffset?: number;
  musicFolderId?: string;
}

export interface Search3Counts {
  artistCount: number;
  albumCount: number;
  songCount: number;
  playlistCount?: number;
}

export interface SyncResult {
  synced: boolean;
  playStatsRefreshed?: boolean;
  artistCount?: number;
  albumCount?: number;
  songCount?: number;
  playlistCount?: number;
  lastScan?: string;
  lastSyncedAt?: string;
}

export interface ScrobbleParams {
  id: string;
  time?: number;
  submission?: boolean;
}

export interface SetRatingParams {
  id: string;
  rating: number;
}

export interface StarParams {
  id?: string | string[];
  albumId?: string | string[];
  artistId?: string | string[];
}

export type UnstarParams = StarParams;



export const subsonicErrorSchema = z.object({
  code: z.number(),
  message: z.string(),
});

export const pingResponseSchema = z.object({
  status: z.string(),
  version: z.string(),
  type: z.string().optional(),
  serverVersion: z.string().optional(),
  openSubsonic: z.boolean().optional(),
  error: subsonicErrorSchema.optional(),
});

export const subsonicPingResponseWrapperSchema = z.object({
  "subsonic-response": pingResponseSchema,
});

export const subsonicResponseSchema = z.object({
  status: z.string(),
  version: z.string().optional(),
  type: z.string().optional(),
  serverVersion: z.string().optional(),
  openSubsonic: z.boolean().optional(),
  error: subsonicErrorSchema.optional(),
});

export const subsonicResponseWrapperSchema = z.object({
  "subsonic-response": subsonicResponseSchema,
});

export const subsonicEmptyResponseSchema = subsonicResponseSchema;
export const subsonicEmptyResponseWrapperSchema = subsonicResponseWrapperSchema;

export const scanStatusSchema = z.object({
  scanning: z.boolean(),
  count: z.number().optional().nullable(),
  folderCount: z.number().optional().nullable(),
  lastScan: z.string().optional().nullable(),
  scanType: z.string().optional().nullable(),
  elapsedTime: z.number().optional().nullable(),
});

export const getScanStatusResponseSchema = z.object({
  status: z.string(),
  version: z.string(),
  type: z.string().optional(),
  serverVersion: z.string().optional(),
  openSubsonic: z.boolean().optional(),
  error: subsonicErrorSchema.optional(),
  scanStatus: scanStatusSchema.optional(),
});

export const subsonicGetScanStatusResponseWrapperSchema = z.object({
  "subsonic-response": getScanStatusResponseSchema,
});

export const artistID3Schema = z.object({
  id: z.string(),
  name: z.string(),
  coverArt: z.string().optional().nullable(),
  artistImageUrl: z.string().optional().nullable(),
  albumCount: z.number().optional().nullable(),
  starred: z.string().optional().nullable(),
  userRating: z.number().optional().nullable(),
  musicBrainzId: z.string().optional().nullable(),
  sortName: z.string().optional().nullable(),
  roles: z.array(z.string()).optional().nullable(),
});

export const itemDateSchema = z.object({
  year: z.number().optional().nullable(),
  month: z.number().optional().nullable(),
  day: z.number().optional().nullable(),
});

export const nameItemSchema = z.object({
  name: z.string(),
});

export const artistRefSchema = z.object({
  id: z.string(),
  name: z.string(),
});

export const albumID3Schema = z.object({
  id: z.string(),
  name: z.string(),
  artist: z.string().optional().nullable(),
  artistId: z.string().optional().nullable(),
  coverArt: z.string().optional().nullable(),
  songCount: z.number().optional().nullable(),
  duration: z.number().optional().nullable(),
  playCount: z.number().optional().nullable(),
  created: z.string().optional().nullable(),
  played: z.string().optional().nullable(),
  starred: z.string().optional().nullable(),
  year: z.number().optional().nullable(),
  genre: z.string().optional().nullable(),
  genres: z
    .array(z.union([z.string(), nameItemSchema]))
    .optional()
    .nullable(),
  userRating: z.number().optional().nullable(),
  musicBrainzId: z.string().optional().nullable(),
  isCompilation: z.boolean().optional().nullable(),
  sortName: z.string().optional().nullable(),
  originalReleaseDate: itemDateSchema.optional().nullable(),
  releaseDate: itemDateSchema.optional().nullable(),
  releaseTypes: z.array(z.string()).optional().nullable(),
  recordLabels: z.array(nameItemSchema).optional().nullable(),
  artists: z.array(artistRefSchema).optional().nullable(),
  displayArtist: z.string().optional().nullable(),
  explicitStatus: z.string().optional().nullable(),
  version: z.string().optional().nullable(),
});

export const contributorSchema = z.object({
  role: z.string().optional().nullable(),
  subRole: z.string().optional().nullable(),
  artist: artistRefSchema.optional().nullable(),
});

export const childSchema = z.object({
  id: z.string(),
  parent: z.string().optional().nullable(),
  isDir: z.boolean().optional().nullable(),
  title: z.string(),
  album: z.string().optional().nullable(),
  artist: z.string().optional().nullable(),
  track: z.number().optional().nullable(),
  year: z.number().optional().nullable(),
  genre: z.string().optional().nullable(),
  genres: z
    .array(z.union([z.string(), nameItemSchema]))
    .optional()
    .nullable(),
  coverArt: z.string().optional().nullable(),
  size: z.number().optional().nullable(),
  contentType: z.string().optional().nullable(),
  suffix: z.string().optional().nullable(),
  duration: z.number().optional().nullable(),
  bitRate: z.number().optional().nullable(),
  path: z.string().optional().nullable(),
  isVideo: z.boolean().optional().nullable(),
  userRating: z.number().optional().nullable(),
  averageRating: z.number().optional().nullable(),
  playCount: z.number().optional().nullable(),
  discNumber: z.number().optional().nullable(),
  created: z.string().optional().nullable(),
  played: z.string().optional().nullable(),
  starred: z.string().optional().nullable(),
  albumId: z.string().optional().nullable(),
  artistId: z.string().optional().nullable(),
  type: z.string().optional().nullable(),
  bpm: z.number().optional().nullable(),
  comment: z.string().optional().nullable(),
  sortName: z.string().optional().nullable(),
  mediaType: z.string().optional().nullable(),
  musicBrainzId: z.string().optional().nullable(),
  isrc: z.array(z.string()).optional().nullable(),
  channelCount: z.number().optional().nullable(),
  samplingRate: z.number().optional().nullable(),
  bitDepth: z.number().optional().nullable(),
  artists: z.array(artistRefSchema).optional().nullable(),
  displayArtist: z.string().optional().nullable(),
  albumArtists: z.array(artistRefSchema).optional().nullable(),
  displayAlbumArtist: z.string().optional().nullable(),
  contributors: z.array(contributorSchema).optional().nullable(),
  displayComposer: z.string().optional().nullable(),
  explicitStatus: z.string().optional().nullable(),
});

export const searchResult3Schema = z.object({
  artist: z.array(artistID3Schema).optional(),
  album: z.array(albumID3Schema).optional(),
  song: z.array(childSchema).optional(),
});

export const search3ResponseSchema = z.object({
  status: z.string(),
  version: z.string(),
  type: z.string().optional(),
  serverVersion: z.string().optional(),
  openSubsonic: z.boolean().optional(),
  error: subsonicErrorSchema.optional(),
  searchResult3: searchResult3Schema.optional(),
});

export const subsonicSearch3ResponseWrapperSchema = z.object({
  "subsonic-response": search3ResponseSchema,
});

export const playlistSchema = z.object({
  id: z.string(),
  name: z.string(),
  comment: z.string().optional().nullable(),
  owner: z.string().optional().nullable(),
  public: z.boolean().optional().nullable(),
  songCount: z.number().optional().nullable(),
  duration: z.number().optional().nullable(),
  created: z.string().optional().nullable(),
  changed: z.string().optional().nullable(),
  coverArt: z.string().optional().nullable(),
  allowedUser: z.array(z.string()).optional().nullable(),
  readOnly: z.boolean().optional().nullable(),
  readonly: z.boolean().optional().nullable(),
  validUntil: z.string().optional().nullable(),
});

export const getPlaylistsResponseSchema = z.object({
  status: z.string(),
  version: z.string(),
  type: z.string().optional(),
  serverVersion: z.string().optional(),
  openSubsonic: z.boolean().optional(),
  error: subsonicErrorSchema.optional(),
  playlists: z
    .object({
      playlist: z.array(playlistSchema).optional().nullable(),
    })
    .optional(),
});

export const subsonicGetPlaylistsResponseWrapperSchema = z.object({
  "subsonic-response": getPlaylistsResponseSchema,
});

export const playlistWithEntriesSchema = playlistSchema.extend({
  entry: z.array(childSchema).optional().nullable(),
});

export const getPlaylistResponseSchema = z.object({
  status: z.string(),
  version: z.string(),
  type: z.string().optional(),
  serverVersion: z.string().optional(),
  openSubsonic: z.boolean().optional(),
  error: subsonicErrorSchema.optional(),
  playlist: playlistWithEntriesSchema.optional(),
});

export const subsonicGetPlaylistResponseWrapperSchema = z.object({
  "subsonic-response": getPlaylistResponseSchema,
});

export type AlbumList2Type =
  | "random"
  | "newest"
  | "highest"
  | "frequent"
  | "recent"
  | "alphabeticalByName"
  | "alphabeticalByArtist"
  | "starred"
  | "byYear"
  | "byGenre"
  | (string & {});

export interface GetAlbumList2Params {
  type: AlbumList2Type;
  size?: number;
  offset?: number;
  fromYear?: number;
  toYear?: number;
  genre?: string;
  musicFolderId?: string;
}

export const albumList2Schema = z.object({
  album: z.union([z.array(albumID3Schema), albumID3Schema]).optional().nullable(),
});

export const getAlbumList2ResponseSchema = z.object({
  status: z.string(),
  version: z.string().optional(),
  type: z.string().optional(),
  serverVersion: z.string().optional(),
  openSubsonic: z.boolean().optional(),
  error: subsonicErrorSchema.optional(),
  albumList2: albumList2Schema.optional(),
  albumList: albumList2Schema.optional(),
});

export const subsonicGetAlbumList2ResponseWrapperSchema = z.object({
  "subsonic-response": getAlbumList2ResponseSchema,
});

export const albumWithSongsID3Schema = albumID3Schema.extend({
  song: z.union([z.array(childSchema), childSchema]).optional().nullable(),
});

export const getAlbumResponseSchema = z.object({
  status: z.string(),
  version: z.string().optional(),
  type: z.string().optional(),
  serverVersion: z.string().optional(),
  openSubsonic: z.boolean().optional(),
  error: subsonicErrorSchema.optional(),
  album: albumWithSongsID3Schema.optional(),
});

export const subsonicGetAlbumResponseWrapperSchema = z.object({
  "subsonic-response": getAlbumResponseSchema,
});

export type SubsonicError = z.infer<typeof subsonicErrorSchema>;
export type PingResponse = z.infer<typeof pingResponseSchema>;
export type SubsonicPingResponseWrapper = z.infer<
  typeof subsonicPingResponseWrapperSchema
>;
export type ScanStatus = z.infer<typeof scanStatusSchema>;
export type GetScanStatusResponse = z.infer<typeof getScanStatusResponseSchema>;
export type SubsonicGetScanStatusResponseWrapper = z.infer<
  typeof subsonicGetScanStatusResponseWrapperSchema
>;
export type ArtistID3 = z.infer<typeof artistID3Schema>;
export type AlbumID3 = z.infer<typeof albumID3Schema>;
export type Child = z.infer<typeof childSchema>;
export type SearchResult3 = z.infer<typeof searchResult3Schema>;
export type Search3Response = z.infer<typeof search3ResponseSchema>;
export type SubsonicSearch3ResponseWrapper = z.infer<
  typeof subsonicSearch3ResponseWrapperSchema
>;
export type Playlist = z.infer<typeof playlistSchema>;
export type GetPlaylistsResponse = z.infer<typeof getPlaylistsResponseSchema>;
export type SubsonicGetPlaylistsResponseWrapper = z.infer<
  typeof subsonicGetPlaylistsResponseWrapperSchema
>;
export type PlaylistWithEntries = z.infer<typeof playlistWithEntriesSchema>;
export type GetPlaylistResponse = z.infer<typeof getPlaylistResponseSchema>;
export type SubsonicGetPlaylistResponseWrapper = z.infer<
  typeof subsonicGetPlaylistResponseWrapperSchema
>;
export type GetAlbumList2Response = z.infer<typeof getAlbumList2ResponseSchema>;
export type SubsonicGetAlbumList2ResponseWrapper = z.infer<
  typeof subsonicGetAlbumList2ResponseWrapperSchema
>;
export interface AlbumWithSongsID3 extends AlbumID3 {
  song?: Child[];
}
export type GetAlbumResponse = z.infer<typeof getAlbumResponseSchema>;
export type SubsonicGetAlbumResponseWrapper = z.infer<
  typeof subsonicGetAlbumResponseWrapperSchema
>;

export interface RefreshPlayStatsSuccess {
  refreshed: true;
  albumsUpdated: number;
  songsUpdated: number;
}

export interface RefreshPlayStatsFailure {
  refreshed: false;
}

export type RefreshPlayStatsResult =
  | RefreshPlayStatsSuccess
  | RefreshPlayStatsFailure;

export type SubsonicResponse = z.infer<typeof subsonicResponseSchema>;
export type SubsonicResponseWrapper = z.infer<
  typeof subsonicResponseWrapperSchema
>;
export type SubsonicEmptyResponse = SubsonicResponse;
export type SubsonicEmptyResponseWrapper = SubsonicResponseWrapper;

export const similarArtistSchema = z.object({
  id: z.string(),
  name: z.string(),
  albumCount: z.number().optional().nullable(),
  coverArt: z.string().optional().nullable(),
  artistImageUrl: z.string().optional().nullable(),
});

export const artistInfoSchema = z.object({
  biography: z.string().optional().nullable(),
  musicBrainzId: z.string().optional().nullable(),
  lastFmUrl: z.string().optional().nullable(),
  smallImageUrl: z.string().optional().nullable(),
  mediumImageUrl: z.string().optional().nullable(),
  largeImageUrl: z.string().optional().nullable(),
  similarArtist: z
    .union([z.array(similarArtistSchema), similarArtistSchema])
    .optional()
    .nullable(),
});

export const getArtistInfoResponseSchema = z.object({
  status: z.string(),
  version: z.string().optional(),
  type: z.string().optional(),
  serverVersion: z.string().optional(),
  openSubsonic: z.boolean().optional(),
  error: subsonicErrorSchema.optional(),
  artistInfo: artistInfoSchema.optional(),
  artistInfo2: artistInfoSchema.optional(),
});

export const subsonicGetArtistInfoResponseWrapperSchema = z.object({
  "subsonic-response": getArtistInfoResponseSchema,
});

export type SimilarArtist = z.infer<typeof similarArtistSchema>;
export type ArtistInfo = z.infer<typeof artistInfoSchema>;
export type GetArtistInfoResponse = z.infer<typeof getArtistInfoResponseSchema>;
export type SubsonicGetArtistInfoResponseWrapper = z.infer<
  typeof subsonicGetArtistInfoResponseWrapperSchema
>;

export interface UpdatePlaylistParams {
  playlistId: string;
  name?: string;
  comment?: string;
  public?: boolean;
  songIdToAdd?: string[];
  songIndexToRemove?: number[];
}

export interface AddSongToPlaylistsResult {
  succeeded: string[];
  failed: { playlistId: string; error: unknown }[];
}

export interface CreatePlaylistParams {
  name: string;
  comment?: string;
  public?: boolean;
  songIds?: string[];
}
