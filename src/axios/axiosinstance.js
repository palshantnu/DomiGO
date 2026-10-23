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
axiosinstance.interceptors.response.use(
  (response) => {
    // "This device is not active for this user." -> tracking band + popup
    notifyIfInactiveDevice(response?.data);
    return response;
  },
  (error) => {
    notifyIfInactiveDevice(error?.response?.data);
    return Promise.reject(error);
  }
);

export default axiosinstance;