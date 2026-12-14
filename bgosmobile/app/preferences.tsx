import React from 'react';
import { Redirect } from 'expo-router';

/**
 * Compatibility route: Brand & Preferences now live directly under
 * Business Profile -> Brand tab (`/manage-profile?tab=brand`).
 */
export default function PreferencesRedirectScreen() {
  return <Redirect href="/manage-profile?tab=brand" />;
}
