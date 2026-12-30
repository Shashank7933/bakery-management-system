import * as Updates from 'expo-updates';

/**
 * Checks Expo EAS for a newer over-the-air JS update on the current channel.
 * Safe no-op inside Expo Go and local dev builds.
 * Returns true if a new update was downloaded and is ready to apply via reloadAsync().
 */
export async function checkAndFetchOtaUpdate(): Promise<boolean> {
  if (__DEV__ || !Updates.isEnabled) {
    return false;
  }

  try {
    const result = await Updates.checkForUpdateAsync();
    if (!result.isAvailable) {
      return false;
    }
    const fetched = await Updates.fetchUpdateAsync();
    return fetched.isNew;
  } catch {
    // Stay silent when offline or when Expo update server is temporarily unreachable.
    return false;
  }
}

export async function applyOtaUpdate(): Promise<void> {
  if (__DEV__ || !Updates.isEnabled) {
    return;
  }
  await Updates.reloadAsync();
}
