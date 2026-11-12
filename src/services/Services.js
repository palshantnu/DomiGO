import axiosinstance from '../axios/axiosinstance'
import EndPoints from './EndPoints'

export const checkEmailOrMobileIsExistOrNotService = (data) => 
  axiosinstance.post(EndPoints.checkEmailOrMobileIsExistOrNot, data)

export const logoutService = () =>
  axiosinstance.post(EndPoints.logout)

export const setActiveDeviceService = (deviceId) =>
  axiosinstance.patch(EndPoints.activeDevice, { deviceId })

export const deleteAccountService = () =>
  axiosinstance.delete(EndPoints.deleteAccount)

export const getUserPersonalInfoService = (token) => 
  axiosinstance.get(`${EndPoints.getUserPersonalInfo}`)
// export const updateUserPersonalInfoService = (data) => axiosinstance.put('users/v1/profile', data)
export const updateUserPersonalInfoService = (data) =>
  axiosinstance.put(
    'users/v1/profile',
    data,
    {
      headers: {
        'Content-Type': 'multipart/form-data',
        Accept: 'application/json',
      },
    }
  );

export const changePasswordService = (data) => axiosinstance.patch(EndPoints.changePassword, data)

export const getFamilyMemberService = (token) => 
  axiosinstance.get(`${EndPoints.getFamilyMember}/${token}`)

export const getTripService = () =>
  axiosinstance.get(`${EndPoints.tripList}`)

export const getTaxProfileService = (year) =>
  axiosinstance.get(EndPoints.taxProfile, { params: { year } })

export const updateTaxProfileService = (data) =>
  axiosinstance.put(EndPoints.taxProfile, data)

export const getTaxReportService = (year) =>
  axiosinstance.get(EndPoints.taxReport, { params: { year } })

export const getWageComponentsService = (year) =>
  axiosinstance.get(EndPoints.wageComponents, { params: { year } })

export const updateWageComponentsService = (data) =>
  axiosinstance.put(EndPoints.wageComponents, data)

export const getComplexTaxReportService = (year) =>
  axiosinstance.get(EndPoints.complexTaxReport, { params: { year } })