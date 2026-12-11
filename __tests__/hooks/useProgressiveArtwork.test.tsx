import React from "react";
import renderer, { act } from "react-test-renderer";

import { useProgressiveArtwork } from "@/hooks/useProgressiveArtwork";
import {
  ARTWORK_SIZE_LARGE,
  ARTWORK_SIZE_NATIVE,
  ArtworkSize,
} from "@/services/coverArtCache";

const mockGetCachePathAsync = jest.fn();
const mockLoadAsync = jest.fn();
const mockWriteToCacheAsync = jest.fn();

jest.mock("expo-image", () => ({
  Image: {
    getCachePathAsync: (...args: any[]) => mockGetCachePathAsync(...args),
    loadAsync: (...args: any[]) => mockLoadAsync(...args),
    writeToCacheAsync: (...args: any[]) => mockWriteToCacheAsync(...args),
  },
}));

function TestHarness({
  artId,
  getArtUrl,
  externalUri,
  onResult,
}: {
  artId: string | null | undefined;
  getArtUrl: ((id?: string | null, size?: ArtworkSize) => string | null) | null;
  externalUri?: string | null;
  onResult: (res: { uri: string | null; cacheKey: string | undefined }) => void;
}) {
  const result = useProgressiveArtwork(artId, getArtUrl, externalUri);
  onResult(result);
  return null;
}

const makeGetArtUrl = () => (id?: string | null, size?: ArtworkSize) => {
  if (!id) return null;
  if (size === ARTWORK_SIZE_NATIVE) {
    return `https://example.com/rest/getCoverArt.view?id=${id}`;
  }
  return `https://example.com/rest/getCoverArt.view?id=${id}&size=${size ?? 300}`;
};

describe("useProgressiveArtwork", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetCachePathAsync.mockResolvedValue(null);
    mockWriteToCacheAsync.mockResolvedValue(undefined);
  });

  it("starts with 600px artwork and upgrades to native once downloaded", async () => {
    let resolveLoad!: (val: any) => void;
    mockLoadAsync.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveLoad = resolve;
        }),
    );

    let latest: { uri: string | null; cacheKey: string | undefined } = {
      uri: null,
      cacheKey: undefined,
    };

    await act(async () => {
      renderer.create(
        <TestHarness
          artId="al-1"
          getArtUrl={makeGetArtUrl()}
          onResult={(res) => {
            latest = res;
          }}
        />,
      );
    });

    expect(latest).toEqual({
      uri: `https://example.com/rest/getCoverArt.view?id=al-1&size=${ARTWORK_SIZE_LARGE}`,
      cacheKey: "al-1-600",
    });

    await act(async () => {
      resolveLoad({ width: 1200, height: 1200 });
    });

    expect(latest).toEqual({
      uri: "https://example.com/rest/getCoverArt.view?id=al-1",
      cacheKey: "al-1-native",
    });
    expect(mockWriteToCacheAsync).toHaveBeenCalledWith(
      { width: 1200, height: 1200 },
      "al-1-native",
    );
  });

  it("upgrades immediately when native artwork is already in disk cache", async () => {
    mockGetCachePathAsync.mockResolvedValue("/cache/al-2-native.jpg");

    let latest: { uri: string | null; cacheKey: string | undefined } = {
      uri: null,
      cacheKey: undefined,
    };

    await act(async () => {
      renderer.create(
        <TestHarness
          artId="al-2"
          getArtUrl={makeGetArtUrl()}
          onResult={(res) => {
            latest = res;
          }}
        />,
      );
    });

    expect(mockLoadAsync).not.toHaveBeenCalled();
    expect(latest).toEqual({
      uri: "https://example.com/rest/getCoverArt.view?id=al-2",
      cacheKey: "al-2-native",
    });
  });

  it("ignores stale native download when artId changes mid-flight", async () => {
    let resolveFirst!: (val: any) => void;
    mockLoadAsync
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockImplementationOnce(() => new Promise(() => {}));

    let latest: { uri: string | null; cacheKey: string | undefined } = {
      uri: null,
      cacheKey: undefined,
    };
    const getArtUrl = makeGetArtUrl();

    let root: any;
    await act(async () => {
      root = renderer.create(
        <TestHarness
          artId="al-1"
          getArtUrl={getArtUrl}
          onResult={(res) => {
            latest = res;
          }}
        />,
      );
    });

    await act(async () => {
      root.update(
        <TestHarness
          artId="al-2"
          getArtUrl={getArtUrl}
          onResult={(res) => {
            latest = res;
          }}
        />,
      );
    });

    await act(async () => {
      resolveFirst({ width: 1200, height: 1200 });
    });

    expect(latest).toEqual({
      uri: `https://example.com/rest/getCoverArt.view?id=al-2&size=${ARTWORK_SIZE_LARGE}`,
      cacheKey: "al-2-600",
    });
  });

  it("returns external URL directly without native download", async () => {
    let latest: { uri: string | null; cacheKey: string | undefined } = {
      uri: null,
      cacheKey: undefined,
    };

    await act(async () => {
      renderer.create(
        <TestHarness
          artId="ar-1"
          getArtUrl={makeGetArtUrl()}
          externalUri="https://cdn.example.com/artist.jpg"
          onResult={(res) => {
            latest = res;
          }}
        />,
      );
    });

    expect(mockLoadAsync).not.toHaveBeenCalled();
    expect(latest).toEqual({
      uri: "https://cdn.example.com/artist.jpg",
      cacheKey: "ar-1-600",
    });
  });
});
