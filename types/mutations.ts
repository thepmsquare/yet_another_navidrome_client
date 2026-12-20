export type MutationType = "star" | "unstar" | "setRating" | "addToPlaylist";

export interface StarMutationPayload {
  id?: string | string[];
  albumId?: string | string[];
  artistId?: string | string[];
}

export interface SetRatingMutationPayload {
  id: string;
  rating: number;
}

export interface AddToPlaylistMutationPayload {
  songId: string;
  playlistIds: string[];
}

export type MutationPayload =
  | StarMutationPayload
  | SetRatingMutationPayload
  | AddToPlaylistMutationPayload;

export interface PendingMutation {
  id: number;
  type: MutationType;
  payload: MutationPayload;
  attempts: number;
  createdAt: number;
}
