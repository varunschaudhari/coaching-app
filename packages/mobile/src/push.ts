import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import type { MobileApi } from './api';

let registered: string | null = null;

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/**
 * Asks for permission and sends this phone's Expo push token to the API, so notices, homework
 * and results reach it. It does nothing on a simulator or before the EAS project is set up.
 */
export async function registerPush(api: MobileApi): Promise<void> {
  if (!Device.isDevice) return;
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  const projectId = extra?.eas?.projectId || Constants.easConfig?.projectId;
  // No EAS project id yet (see the README): push stays off, everything else works.
  if (!projectId) return;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Updates',
      importance: Notifications.AndroidImportance.HIGH,
    });
  }
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return;
  try {
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
    await api.post('/me/push-tokens', {
      token: data,
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
    });
    registered = data;
  } catch {
    // Push is a nice-to-have: a failure here must never stop the app.
  }
}

/** Stops pushes to this phone when the user signs out. */
export async function unregisterPush(api: MobileApi): Promise<void> {
  if (!registered) return;
  await api.del('/me/push-tokens', { token: registered });
  registered = null;
}
