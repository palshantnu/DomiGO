import { LOGOUT_SUCCESS, TOKEN_REFRESHED, SIGN_IN_REQUEST, SIGN_IN_SUCCESS, SIGN_UP_FAILURE, SIGN_UP_REQUEST, SIGN_UP_SUCCESS, UPDATE_PERSONAL_DATA } from "../actions/action-types"


const initialState = {
  userData: [],
  loginToken: null,
  refreshToken: null,
  SignIn: false,
  userPersonalData: null,

}

export const authReducer = (state = initialState, { type, payload }) => {
  switch (type) {
    case SIGN_IN_REQUEST:
      return {
        ...state, userData: [], SignIn: false,
      }
    case SIGN_IN_SUCCESS:
      return {
        ...state,
        userData: payload?.result,
        loginToken: payload?.token,
        refreshToken: payload?.refreshToken || null,
        SignIn: true,
      }
    case SIGN_UP_REQUEST:
      return { ...state, userData: [] }
    case SIGN_UP_SUCCESS:
      return {
        ...state,
        userData: payload?.user ? { ...payload?.user } : [],
        SignIn: true,
        loginToken: payload?.token || null,
        refreshToken: payload?.refreshToken || null,
      }
    case SIGN_UP_FAILURE:
      return { ...state, userData: [] }
    //   case UPDATE_PERSONAL_DATA: {
    //     return {
    //         ...state,
    //         userPersonalData: {
    //             ...payload,
    //         },
    //         userData: {
    //             ...state.userData,
    //             email: payload?.email,
    //         },
    //     }
    // }
    case UPDATE_PERSONAL_DATA: {
  return {
    ...state,
    userPersonalData: payload,
    userData: {
      ...state.userData,
      ...payload,
    },
  };
}
   
    case TOKEN_REFRESHED:
      return {
        ...state,
        loginToken: payload?.token || state.loginToken,
        refreshToken: payload?.refreshToken || state.refreshToken,
      }
    case LOGOUT_SUCCESS:
      return {
        ...state,
        userData: [],
        SignIn: false,
        loginToken: null,
        refreshToken: null,
        userPersonalData: null,
      }
    default:
      return state
  }
}