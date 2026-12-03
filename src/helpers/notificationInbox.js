import { NativeModules, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { store } from '../redux/store';
import {
  CREATE_NOTIFICATION_V1,
  GET_NOTIFICATION,
} from '../redux/actions/action-creator';
import { getUserIdFromToken } from './MainTracker';

// Location alerts (tracking disabled / not always / missing / spoofing) phone khud bhejta hai.
// Native unhe ek log me rakhta hai; yahan se wo POST notifications/v1 se backend ki
// Notifications list me jaati hain, taaki Alerts screen me baaki notifications ke saath dikhein.
// Jo POST fail ho (offline), wo AsyncStorage me rehti hain aur agli baar dobara jaati hain.
const PENDING_KEY = 'DOMIGO_PENDING_LOCATION_ALERTS';
const MAX_PENDING = 50;

let syncing = false;

const readPending = async () => {
  try {
    const value = JSON.parse((await AsyncStorage.getItem(PENDING_KEY)) || '[]');
    return Array.isArray(value) ? value : [];
  } catch (e) {
    return [];
  }
};

const consumeNativeLog = async () => {
  try {
    const json = await NativeModules.LocationTracker?.consumeLocationAlertLog?.();
    const value = JSON.parse(json || '[]');
    return Array.isArray(value) ? value : [];
  } catch (e) {
    console.log('consumeLocationAlertLog error', e);
    return [];
  }
};

export const syncLocationAlertsToInbox = async () => {
  const { loginToken, userData } = store.getState().auth || {};
  if (syncing || !loginToken) return;
  syncing = true;
  try {
    const userId = Number(getUserIdFromToken(loginToken) || userData?.id);
    // Pending entries us user ki hain jiske login me wo bani thi; doosra user login kare to chhod do
    const pending = (await readPending()).filter((i) => !i.userId || i.userId === userId);
    const fresh = (await consumeNativeLog()).map((i) => ({ ...i, userId }));
    const items = [...pending, ...fresh];
    if (!items.length) return;

    // userId na mile to bhejo hi mat: bina userId ke notification sab users ki ban sakti hai
    if (!Number.isFinite(userId) || userId <= 0) {
      await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(items.slice(-MAX_PENDING)));
      return;
    }

    const failed = [];
    let created = 0;
    for (const item of items) {
      try {
        await store.dispatch(
          CREATE_NOTIFICATION_V1({
            title: item.title,
            description: item.description,
            userId,
            type: 'BANNER',
            category: 'LOCATION',
            source: 'PREFERENCE',
            notificationKey: item.notificationKey,
            metadata: {
              detectedAt: new Date(Number(item.timestamp) || Date.now()).toISOString(),
              platform: Platform.OS,
            },
          })
        );
        created += 1;
      } catch (e) {
        // 4xx = data me galti, dobara bhejne ka fayda nahi; network / 5xx / 401 = baad me retry
        const status = e?.statusCode || e?.status;
        if (!status || status >= 500 || status === 401) failed.push(item);
      }
    }

    await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(failed.slice(-MAX_PENDING)));
    if (created > 0) {
      store.dispatch(GET_NOTIFICATION()).catch(() => {});
    }
  } catch (e) {
    console.log('syncLocationAlertsToInbox error', e);
  } finally {
    syncing = false;
  }
};
