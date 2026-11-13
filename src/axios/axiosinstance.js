import axios from 'axios';
import { store } from '../redux/store';
import { getDeviceIdForAuth, notifyIfInactiveDevice } from '../helpers/deviceId';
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

// Login token 15 din me expire hota hai aur refresh token nahi hai. Expire hone
// ke baad har API 401 deti hai, isliye user ko logout karke Login par bhejte hain
// (SignIn false hote hi navigator Login stack dikha deta hai).
let sessionExpiring = false;
const handleSessionExpired = async () => {
  if (sessionExpiring) return;
  sessionExpiring = true;
  try {
    // Ye files axiosinstance ko import karti hain, isliye yahin load karte hain
    const { LOGOUT, CLEAR_USER_SUBSCRIPTION } = require('../redux/actions/action-creator');
    const DomigoTracker = require('../helpers/MainTracker').default;
    const { CustomToast } = require('../helpers/CommonHelpers');
    const AsyncStorage = require('@react-native-async-storage/async-storage').default;

    DomigoTracker.stopDomigoTracking();
    DomigoTracker.clearUserData();
    await AsyncStorage.removeItem('DOMIGO_TRACKING_ENABLED');
    store.dispatch(LOGOUT());
    store.dispatch(CLEAR_USER_SUBSCRIPTION());
    CustomToast.show('Your session has expired. Please log in again.');
  } catch (e) {
    console.log('handleSessionExpired error', e);
  } finally {
    sessionExpiring = false;
  }
};

axiosinstance.interceptors.response.use(
  (response) => {
    // "This device is not active for this user." -> tracking band + popup
    notifyIfInactiveDevice(response?.data);
    return response;
  },
  (error) => {
    notifyIfInactiveDevice(error?.response?.data);
    // Sirf tab jab token bheja gaya tha (galat password wale login 401 par nahi)
    if (error?.response?.status === 401 && error?.config?.headers?.Authorization) {
      handleSessionExpired();
    }
    return Promise.reject(error);
  }
);

export default axiosinstance;