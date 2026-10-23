import { NativeModules, Platform } from 'react-native';
import DeviceInfo from 'react-native-device-info';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Android: ANDROID_ID, iOS: identifierForVendor (ios/DeviceVendorId.m).
// Dono har device par alag hote hain aur backup se restore nahi hote.
// DeviceInfo.getUniqueId() iOS par NSUserDefaults me cache hota hai jo
// restore ho jata hai, isliye wo yahan kaam nahi karta.
// Note: is file me services/axios import na karein (axiosinstance ise import karta hai).
export const getDeviceId = async () => {
  try {
    const id = Platform.OS === 'android'
      ? await DeviceInfo.getAndroidId()
      : await NativeModules.DeviceVendorId?.getVendorId();
    return id && id !== 'unknown' ? id : null;
  } catch (e) {
    console.log('getDeviceId error', e);
    return null;
  }
};

let cachedAuthDeviceId = null;

// Login/Signup payload aur API "deviceId" header ke liye. Asli ID na mile to
// fallback bhejte hain taaki request me hamesha kuch jaaye.
export const getDeviceIdForAuth = async () => {
  if (cachedAuthDeviceId) return cachedAuthDeviceId;
  const id = await getDeviceId();
  if (id) {
    cachedAuthDeviceId = id;
    return id;
  }
  try {
    return await DeviceInfo.getUniqueId();
  } catch (e) {
    return 'unknown';
  }
};

// ===== Active device check =====
// Backend v1 APIs inactive phone par ye bhejti hain:
// { success: false, message: "This device is not active for this user.", result: {} }
const INACTIVE_DEVICE_MESSAGE = 'device is not active';
export const DEVICE_INACTIVE_KEY = 'DOMIGO_DEVICE_INACTIVE';

export const isInactiveDeviceResponse = (data) => {
  const message = data?.message;
  return typeof message === 'string' && message.toLowerCase().includes(INACTIVE_DEVICE_MESSAGE);
};

export const isDeviceInactive = async () => {
  try {
    return (await AsyncStorage.getItem(DEVICE_INACTIVE_KEY)) === '1';
  } catch (e) {
    return false;
  }
};

export const setDeviceInactive = async (inactive) => {
  try {
    if (inactive) await AsyncStorage.setItem(DEVICE_INACTIVE_KEY, '1');
    else await AsyncStorage.removeItem(DEVICE_INACTIVE_KEY);
  } catch (e) {
    console.log('setDeviceInactive error', e);
  }
};

// deviceIdentity.js handler register karta hai. axios/MainTracker yahan se trigger karte
// hain, taaki unhe deviceIdentity import na karna pade (circular import).
let inactiveDeviceHandler = null;
export const setInactiveDeviceHandler = (fn) => {
  inactiveDeviceHandler = fn;
};
export const triggerInactiveDevice = () => {
  inactiveDeviceHandler?.();
};
export const notifyIfInactiveDevice = (data) => {
  if (!isInactiveDeviceResponse(data)) return false;
  triggerInactiveDevice();
  return true;
};
