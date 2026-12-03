import axios from 'axios';
import { AppState } from 'react-native';
import { store } from '../redux/store';
import { getDeviceIdForAuth, notifyIfInactiveDevice } from '../helpers/deviceId';
import { TOKEN_REFRESHED } from '../redux/actions/action-types';
// import Config from 'react-native-config';

export const baseURL = 'https://stage.mydomigo.com/api/';
// export const baseURL = `${Config.BASE_URL}/api/`;
export const IMAGE_URL = 'https://stage.mydomigo.com/api/';

console.log('baseURL',baseURL);

const axiosinstance = axios.create({
  baseURL,
  timeout: 30000,
});

const requestHandler = async (request) => {
  const { loginToken } = store?.getState()?.auth || '';
  if (loginToken) {
    request.headers.Authorization = `Bearer ${loginToken}`;
  }
  // Active device check wali v1 APIs (locations/v1, locations/hours/v1, trip-days/v1) ke liye
  const deviceId = await getDeviceIdForAuth();
  if (deviceId) {
    request.headers.deviceId = deviceId;
  }
  return request;
};

axiosinstance.interceptors.request.use(requestHandler);

// Refresh token bhi invalid/expire ho gaya (ya purane login me refresh token hai hi
// nahi): user ko logout karke Login par bhejte hain (SignIn false hote hi navigator
// Login stack dikha deta hai).
// Logout ki notice tab tak yaad rehti hai jab tak user OK na dabaye: app background me
// ho ya notice dekhne se pehle band ho jaye, to agli baar app khulne par dikhti hai.
const SESSION_EXPIRED_NOTICE_KEY = 'DOMIGO_SESSION_EXPIRED_NOTICE';
let noticeVisible = false;
const showSessionExpiredNoticeIfPending = async () => {
  if (noticeVisible || AppState.currentState !== 'active') return;
  try {
    const AsyncStorage = require('@react-native-async-storage/async-storage').default;
    if ((await AsyncStorage.getItem(SESSION_EXPIRED_NOTICE_KEY)) !== '1') return;
    // Notice ke dauraan user dobara login kar chuka ho to notice ka matlab nahi
    if (store.getState().auth?.loginToken) {
      await AsyncStorage.removeItem(SESSION_EXPIRED_NOTICE_KEY);
      return;
    }
    noticeVisible = true;
    const { showDeviceAlert } = require('../components/DeviceAlertModal');
    showDeviceAlert({
      icon: 'log-out-outline',
      title: 'You have been logged out',
      message:
        'Your session has expired, so location tracking is paused and your days are not being recorded. Please log in again to resume tracking.',
      buttons: [
        {
          text: 'OK',
          variant: 'primary',
          onPress: () => {
            noticeVisible = false;
            AsyncStorage.removeItem(SESSION_EXPIRED_NOTICE_KEY);
          },
        },
      ],
    });
  } catch (e) {
    noticeVisible = false;
    console.log('showSessionExpiredNotice error', e);
  }
};

let sessionExpiring = false;
const handleSessionExpired = async () => {
  if (sessionExpiring) return;
  sessionExpiring = true;
  try {
    // Ye files axiosinstance ko import karti hain, isliye yahin load karte hain
    const { LOGOUT, CLEAR_USER_SUBSCRIPTION } = require('../redux/actions/action-creator');
    const DomigoTracker = require('../helpers/MainTracker').default;
    const OfflineQueueService = require('../services/OfflineQueueService').default;
    const AsyncStorage = require('@react-native-async-storage/async-storage').default;

    DomigoTracker.stopDomigoTracking();
    // clearUserData() yahan NAHI: token expire rehne ke dauraan background tracking ne jo
    // locations native offline queue me rakhi hain, wo usse delete ho jaati thi (locations
    // miss hone ki wajah yahi thi). Wahi user dobara login kare to queue flush ho jayegi;
    // doosra user login kare to native setConfig(userId) khud purana data hata deta hai.
    // JS queue user ke hisaab se alag nahi hoti, isliye sirf use saaf karte hain.
    await OfflineQueueService.clear();
    await AsyncStorage.removeItem('DOMIGO_TRACKING_ENABLED');
    await AsyncStorage.setItem(SESSION_EXPIRED_NOTICE_KEY, '1');
    store.dispatch(LOGOUT());
    store.dispatch(CLEAR_USER_SUBSCRIPTION());
    showSessionExpiredNoticeIfPending();
  } catch (e) {
    console.log('handleSessionExpired error', e);
  } finally {
    sessionExpiring = false;
  }
};

// JWT ka exp (milliseconds me), na mile to null
const getTokenExpiry = (token) => {
  try {
    let part = String(token).split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    while (part.length % 4) part += '=';
    const { exp } = JSON.parse(global.atob(part));
    return exp ? exp * 1000 : null;
  } catch {
    return null;
  }
};

// Server har refresh par naya refreshToken deta hai aur purana band ho jata hai,
// isliye ek waqt me ek hi refresh call chalti hai; baaki requests usi ka wait karti hain.
// Naya access token lautata hai, refresh token invalid ho to null. Network/server
// error par throw karta hai (tab logout nahi karna, baad me dobara try hoga).
let refreshPromise = null;
const refreshAccessToken = () => {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    const { refreshToken } = store.getState().auth || {};
    if (!refreshToken) return null;

    let res;
    try {
      // Seedha axios: axiosinstance ke interceptors is call par nahi chalne chahiye
      res = await axios.post(`${baseURL}auth/refresh`, { refreshToken }, { timeout: 30000 });
    } catch (e) {
      if (!e?.response || e.response.status >= 500) throw e;
      return null;
    }

    // Galat token par bhi HTTP 201 aata hai, bas success:false
    const body = res?.data || {};
    const newToken = body?.result?.token || body?.token;
    if (body?.success === false || !newToken) return null;

    store.dispatch({
      type: TOKEN_REFRESHED,
      payload: {
        token: newToken,
        refreshToken: body?.result?.refreshToken || body?.refreshToken,
      },
    });
    // Background tracking native se API call karti hai, use bhi naya token chahiye
    const DomigoTracker = require('../helpers/MainTracker').default;
    DomigoTracker.updateNativeToken(newToken);
    return newToken;
  })().finally(() => {
    refreshPromise = null;
  });
  return refreshPromise;
};

// Access token expire hone se pehle hi refresh kar do, taaki background tracking
// (jo native se chalti hai aur khud refresh nahi kar sakti) ka token valid rahe.
const REFRESH_BEFORE_EXPIRY_MS = 3 * 24 * 60 * 60 * 1000;
export const refreshTokenIfExpiringSoon = async () => {
  const { loginToken, refreshToken } = store.getState().auth || {};
  if (!loginToken || !refreshToken) return;
  const expiry = getTokenExpiry(loginToken);
  if (!expiry || expiry - Date.now() > REFRESH_BEFORE_EXPIRY_MS) return;
  try {
    const token = await refreshAccessToken();
    if (!token && expiry <= Date.now()) handleSessionExpired();
  } catch (e) {
    console.log('refreshTokenIfExpiringSoon error', e?.message || e);
  }
};

AppState.addEventListener('change', (state) => {
  if (state === 'active') {
    refreshTokenIfExpiringSoon();
    showSessionExpiredNoticeIfPending();
  }
});
// App launch par: pichhli baar notice dekhe bina app band ho gaya tha
setTimeout(showSessionExpiredNoticeIfPending, 1500);

axiosinstance.interceptors.response.use(
  (response) => {
    // "This device is not active for this user." -> tracking band + popup
    notifyIfInactiveDevice(response?.data);
    return response;
  },
  async (error) => {
    notifyIfInactiveDevice(error?.response?.data);
    const config = error?.config;
    // Sirf tab jab token bheja gaya tha (galat password wale login 401 par nahi).
    // Har request sirf ek baar retry hoti hai.
    if (error?.response?.status === 401 && config?.headers?.Authorization && !config._authRetried) {
      config._authRetried = true;
      try {
        const current = store.getState().auth?.loginToken;
        const usedToken = String(config.headers.Authorization).replace('Bearer ', '');
        // Is request ke jaane ke baad token already refresh ho chuka ho to wahi use karo
        const token = current && current !== usedToken ? current : await refreshAccessToken();
        if (token) {
          // Request interceptor naya token laga dega
          return axiosinstance(config);
        }
        handleSessionExpired();
      } catch (e) {
        // Refresh network error: original error hi lautao, user logged in rahe
        console.log('token refresh failed', e?.message || e);
      }
    }
    return Promise.reject(error);
  }
);

export default axiosinstance;
