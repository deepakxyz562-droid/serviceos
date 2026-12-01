import React from 'react';
import { Redirect, useLocalSearchParams } from 'expo-router';

/**
 * Compatibility redirect route for `/(tabs)/photos` and `/photos`.
 * Media Library & Clean AI Photo Studio now live inside the unified Marketing tab.
 */
export default function PhotosCompatibilityRedirect() {
  const params = useLocalSearchParams<{
    mediaId?: string;
    photoId?: string;
    tab?: string;
    mode?: string;
  }>();

  const nextParams: Record<string, string> = {
    mode: params.mode === 'studio' ? 'media_studio' : 'media',
  };
  if (params.tab) nextParams.tab = String(params.tab);
  if (params.mediaId) nextParams.mediaId = String(params.mediaId);
  if (params.photoId) nextParams.photoId = String(params.photoId);

  return (
    <Redirect
      href={{
        pathname: '/(tabs)/marketing',
        params: nextParams,
      }}
    />
  );
}
