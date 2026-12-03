/**
 * @format
 */
import 'react-native-get-random-values';
import { AppRegistry, Platform } from 'react-native';
import Geolocation from '@react-native-community/geolocation';
import App from './App';
import { name as appName } from './app.json';
import messaging from '@react-native-firebase/messaging';

// Background / killed state ka FCM handler App component ke bahar register hona chahiye.
// "notification" wale push ko system khud dikhata hai; yahan sirf log.
messaging().setBackgroundMessageHandler(async remoteMessage => {
  console.log('Background message:', remoteMessage);
});

// By default this library raises the system location prompt itself whenever
// getCurrentPosition/watchPosition runs without permission. On Android the
// prompt must only ever follow the prominent disclosure (locationPermission2),
// so never let the library request it on its own.
if (Platform.OS === 'android') {
  Geolocation.setRNConfiguration({ skipPermissionRequests: true });
}

AppRegistry.registerComponent(appName, () => App);
