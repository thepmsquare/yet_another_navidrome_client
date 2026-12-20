import {
  clearAllPendingMutations,
  deletePendingMutation,
  queueableAddSongToPlaylists,
  queueableSetRating,
  queueableStar,
  queueableUnstar,
  subscribeMutationQueue,
  syncPendingMutations,
  syncSinglePendingMutation,
} from "@/services/mutationQueue";

const mockStar = jest.fn();
const mockUnstar = jest.fn();
const mockSetRating = jest.fn();
const mockAddSongToPlaylists = jest.fn();

jest.mock("@/services/api", () => ({
  star: (...args: unknown[]) => mockStar(...args),
  unstar: (...args: unknown[]) => mockUnstar(...args),
  setRating: (...args: unknown[]) => mockSetRating(...args),
  addSongToPlaylists: (...args: unknown[]) => mockAddSongToPlaylists(...args),
}));

const mockGetConnectivityState = jest.fn();
const mockReportServerNetworkError = jest.fn();

jest.mock("@/services/connectivity", () => ({
  getConnectivityState: () => mockGetConnectivityState(),
  reportServerNetworkError: () => mockReportServerNetworkError(),
}));

const mockAddPendingMutation = jest.fn();
const mockGetPendingMutations = jest.fn();
const mockRemovePendingMutation = jest.fn();
const mockIncrementPendingMutationAttempts = jest.fn();
const mockClearPendingMutations = jest.fn();
const mockUpdateSongStarred = jest.fn();
const mockUpdateAlbumStarred = jest.fn();
const mockUpdateArtistStarred = jest.fn();
const mockUpdateSongRating = jest.fn();
const mockAppendSongToPlaylistLocal = jest.fn();

jest.mock("@/services/db", () => ({
  addPendingMutation: (...args: unknown[]) => mockAddPendingMutation(...args),
  getPendingMutations: () => mockGetPendingMutations(),
  removePendingMutation: (...args: unknown[]) =>
    mockRemovePendingMutation(...args),
  incrementPendingMutationAttempts: (...args: unknown[]) =>
    mockIncrementPendingMutationAttempts(...args),
  clearPendingMutations: () => mockClearPendingMutations(),
  updateSongStarred: (...args: unknown[]) => mockUpdateSongStarred(...args),
  updateAlbumStarred: (...args: unknown[]) => mockUpdateAlbumStarred(...args),
  updateArtistStarred: (...args: unknown[]) => mockUpdateArtistStarred(...args),
  updateSongRating: (...args: unknown[]) => mockUpdateSongRating(...args),
  appendSongToPlaylistLocal: (...args: unknown[]) =>
    mockAppendSongToPlaylistLocal(...args),
}));

describe("mutationQueue service", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetConnectivityState.mockReturnValue({ isEffectivelyOffline: false });
    mockGetPendingMutations.mockReturnValue([]);
    mockStar.mockResolvedValue(true);
    mockUnstar.mockResolvedValue(true);
    mockSetRating.mockResolvedValue(true);
    mockAddSongToPlaylists.mockResolvedValue({
      succeeded: ["pl-1"],
      failed: [],
    });
  });

  it("queues star optimistically when effectively offline without calling api", async () => {
    mockGetConnectivityState.mockReturnValue({ isEffectivelyOffline: true });

    const res = await queueableStar("song-1");

    expect(res).toEqual({ queued: true });
    expect(mockUpdateSongStarred).toHaveBeenCalledWith(
      "song-1",
      expect.any(String),
    );
    expect(mockStar).not.toHaveBeenCalled();
    expect(mockAddPendingMutation).toHaveBeenCalledWith("star", {
      id: "song-1",
    });
  });

  it("queues unstar on network error when online", async () => {
    mockUnstar.mockRejectedValueOnce(new Error("Network request failed"));

    const res = await queueableUnstar({ albumId: "alb-1" });

    expect(res).toEqual({ queued: true });
    expect(mockUpdateAlbumStarred).toHaveBeenCalledWith("alb-1", null);
    expect(mockReportServerNetworkError).toHaveBeenCalled();
    expect(mockAddPendingMutation).toHaveBeenCalledWith("unstar", {
      albumId: "alb-1",
    });
  });

  it("rethrows non-network errors from setRating", async () => {
    mockSetRating.mockRejectedValueOnce(new Error("http error: 401"));

    await expect(queueableSetRating("song-1", 5)).rejects.toThrow(
      "http error: 401",
    );
    expect(mockAddPendingMutation).not.toHaveBeenCalled();
  });

  it("updates local playlist and queues addSongToPlaylists when offline", async () => {
    mockGetConnectivityState.mockReturnValue({ isEffectivelyOffline: true });

    const res = await queueableAddSongToPlaylists("song-1", ["pl-1", "pl-2"]);

    expect(res.queued).toBe(true);
    expect(res.succeeded).toEqual(["pl-1", "pl-2"]);
    expect(mockAppendSongToPlaylistLocal).toHaveBeenCalledWith("pl-1", "song-1");
    expect(mockAppendSongToPlaylistLocal).toHaveBeenCalledWith("pl-2", "song-1");
    expect(mockAddSongToPlaylists).not.toHaveBeenCalled();
    expect(mockAddPendingMutation).toHaveBeenCalledWith("addToPlaylist", {
      songId: "song-1",
      playlistIds: ["pl-1", "pl-2"],
    });
  });

  it("replays pending mutations in order and increments attempts on failure", async () => {
    mockGetPendingMutations.mockReturnValue([
      {
        id: 1,
        type: "star",
        payload: { id: "song-1" },
        attempts: 0,
        createdAt: 100,
      },
      {
        id: 2,
        type: "setRating",
        payload: { id: "song-2", rating: 4 },
        attempts: 0,
        createdAt: 200,
      },
    ]);
    mockSetRating.mockRejectedValueOnce(new Error("timeout"));

    const result = await syncPendingMutations();

    expect(result).toEqual({ synced: 1, failed: 1 });
    expect(mockStar).toHaveBeenCalledWith({ id: "song-1" });
    expect(mockRemovePendingMutation).toHaveBeenCalledWith(1);
    expect(mockIncrementPendingMutationAttempts).toHaveBeenCalledWith(2);
  });

  it("syncs single pending mutation and supports delete/clear notifications", async () => {
    const listener = jest.fn();
    const unsub = subscribeMutationQueue(listener);

    mockGetPendingMutations.mockReturnValue([
      {
        id: 10,
        type: "unstar",
        payload: { artistId: "art-1" },
        attempts: 0,
        createdAt: 100,
      },
    ]);

    const ok = await syncSinglePendingMutation(10);
    expect(ok).toBe(true);
    expect(mockUnstar).toHaveBeenCalledWith({ artistId: "art-1" });
    expect(mockRemovePendingMutation).toHaveBeenCalledWith(10);

    deletePendingMutation(11);
    expect(mockRemovePendingMutation).toHaveBeenCalledWith(11);

    clearAllPendingMutations();
    expect(mockClearPendingMutations).toHaveBeenCalled();
    expect(listener).toHaveBeenCalled();
    unsub();
  });
});
