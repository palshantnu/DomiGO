import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getUserPersonalInfoService, setActiveDeviceService } from '../services/Services';
import { CustomToast } from './CommonHelpers';
import DomigoTracker from './MainTracker';
import { showDeviceAlert } from '../components/DeviceAlertModal';
import {
  getDeviceId,
  getDeviceIdForAuth,
  isDeviceInactive,
  setDeviceInactive,
  setInactiveDeviceHandler,
} from './deviceId';

export { getDeviceId, getDeviceIdForAuth, isDeviceInactive };

// Is phone ki ID jo login/"Use this device" ke time save hui thi.
// AsyncStorage backup ke saath naye phone par restore ho jata hai, jabki
// getDeviceId() naye phone par nayi ID deta hai. Dono alag = backup se restore.
const SAVED_DEVICE_ID_KEY = 'DOMIGO_SAVED_DEVICE_ID';

// Profile API (GET users/profile) me active device result.deviceId me aata hai
const ACTIVE_DEVICE_KEYS = ['deviceId'];

const PROMPTS = {
  restored: {
    icon: 'cloud-download-outline',
    title: 'Restored from Backup',
    message: 'We detected that you have restored from backup. Would you like to make this your active device?',
  },
  otherDevice: {
    icon: 'phone-portrait-outline',
    title: 'Active on Another Device',
    message: 'Your account is currently active on another device. Would you like to make this your active device?',
  },
};

let checkedThisSession = false;
let promptVisible = false;
let pendingPrompt = null;

const saveDeviceId = async (id) => {
  if (!id) return;
  try {
    await AsyncStorage.setItem(SAVED_DEVICE_ID_KEY, id);
  } catch (e) {
    console.log('saveDeviceId error', e);
  }
};

// Login/Signup successful hone par call karein. Naya login = fresh start, isliye
// inactive flag bhi hata dete hain (DomigoTracker start hone se pehle await karein).
export const saveCurrentDeviceId = async () => {
  await setDeviceInactive(false);
  await saveDeviceId(await getDeviceId());
};

const isApiSuccess = (response) => response?.data?.success !== false;

// Tracking sirf tab chalu karo jab user ne login se use enable kiya tha
const restartTrackingIfEnabled = async () => {
  try {
    if ((await AsyncStorage.getItem('DOMIGO_TRACKING_ENABLED')) === '1') {
      DomigoTracker.startDomigoTracking();
    }
  } catch (e) {
    console.log('restartTracking error', e);
  }
};

// Ye phone inactive: native tracking band (koi location/trip nahi jaayegi)
const goInactive = async () => {
  await setDeviceInactive(true);
  DomigoTracker.stopDomigoTracking();
};

const makeThisDeviceActive = async () => {
  try {
    const deviceId = await getDeviceIdForAuth();
    const response = await setActiveDeviceService(deviceId);
    if (!isApiSuccess(response)) {
      throw new Error(response?.data?.message);
    }
    await saveDeviceId(await getDeviceId());
    await setDeviceInactive(false);
    // Tracking start hone se pehle purana state hatao (doosre phone ki trip dobara na bane)
    await DomigoTracker.resetForDeviceSwitch();
    await restartTrackingIfEnabled();
    showDeviceAlert({
      icon: 'checkmark',
      tone: 'success',
      title: 'Success',
      message: 'Your device identifier has been successfully updated. This is now your active device.',
      buttons: [{ text: 'OK' }],
    });
  } catch (e) {
    console.log('makeThisDeviceActive error', e);
    // Kuch save nahi hua, isliye agli baar popup dobara aayega
    CustomToast.show(
      e?.response?.data?.message || e?.message || 'Unable to update your device. Please try again.',
    );
  }
};

const keepOldDevice = async () => {
  // Restore case me dobara "Restored from Backup" na poochein
  await saveDeviceId(await getDeviceId());
  await goInactive();
  CustomToast.show('Location tracking and trip creation are paused on this device.');
};

const showDevicePrompt = (type) => {
  if (promptVisible) return;
  // Background me Alert nahi dikh sakta, app khulne par dikhayenge
  if (AppState.currentState !== 'active') {
    pendingPrompt = type;
    return;
  }
  promptVisible = true;
  const { icon, title, message } = PROMPTS[type];
  const close = (fn) => () => {
    promptVisible = false;
    fn();
  };
  showDeviceAlert({
    icon,
    title,
    message,
    buttons: [
      { text: 'Use this device', variant: 'primary', onPress: close(makeThisDeviceActive) },
      { text: 'Keep old device', variant: 'secondary', onPress: close(keepOldDevice) },
    ],
  });
};

AppState.addEventListener('change', (state) => {
  if (state === 'active' && pendingPrompt) {
    const type = pendingPrompt;
    pendingPrompt = null;
    showDevicePrompt(type);
  }
});

// Server ne "This device is not active for this user." bola (axios ya native se).
// Pehli baar pata chalne par tracking band karke popup. "Keep old device" chun chuke
// hain to baar-baar popup nahi.
const onInactiveDeviceDetected = async () => {
  const alreadyInactive = await isDeviceInactive();
  await goInactive();
  if (!alreadyInactive) showDevicePrompt('otherDevice');
};

setInactiveDeviceHandler(onInactiveDeviceDetected);

// Trip create karne se pehle call karein. Inactive phone par popup dikhata hai aur
// false return karta hai.
export const ensureActiveDevice = async () => {
  if (!(await isDeviceInactive())) return true;
  showDevicePrompt('otherDevice');
  return false;
};

const readActiveDeviceId = (profile) => {
  const key = ACTIVE_DEVICE_KEYS.find(
    (k) => profile && Object.prototype.hasOwnProperty.call(profile, k),
  );
  if (!key) return undefined;
  return profile[key] || null;
};

// Login ke baad: account kisi aur phone par active hai to popup
export const checkActiveDeviceAfterLogin = async () => {
  try {
    const response = await getUserPersonalInfoService();
    const activeId = readActiveDeviceId(response?.data?.result);
    console.log('activeDeviceId from profile =>', activeId);

    // Profile me field nahi: v1 API ka inactive error aate hi popup aa jaayega
    if (activeId === undefined) return;

    const currentId = await getDeviceIdForAuth();
    if (activeId === currentId) return;

    if (!activeId) {
      // Account ka koi active device nahi: chupchaap isi ko active kar do
      await setActiveDeviceService(currentId);
      return;
    }

    // Tracking login par shuru ho chuki hai, jawab aane tak rok do
    await goInactive();
    showDevicePrompt('otherDevice');
  } catch (e) {
    console.log('checkActiveDeviceAfterLogin error', e);
  }
};

// Logged-in user ke liye app start par ek baar call karein.
export const checkRestoredFromBackup = async () => {
  if (checkedThisSession) return;
  checkedThisSession = true;

  const currentId = await getDeviceId();
  if (!currentId) return;

  let savedId = null;
  try {
    savedId = await AsyncStorage.getItem(SAVED_DEVICE_ID_KEY);
  } catch (e) {
    return;
  }

  if (savedId === currentId) return;

  if (!savedId) {
    // Is feature se pehle ke logged-in users: login jaisa hi check. Koi active device
    // nahi to chupchaap ye active, doosra active hai to popup.
    await saveDeviceId(currentId);
    await checkActiveDeviceAfterLogin();
    return;
  }

  showDevicePrompt('restored');
};
