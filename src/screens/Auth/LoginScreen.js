import React, { useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  TextInput,
  Image,
  StatusBar,
  ScrollView,
  Platform,
} from "react-native";
import LinearGradient from "react-native-linear-gradient";
import { SafeAreaView } from "react-native-safe-area-context";
import Ionicons from "react-native-vector-icons/Ionicons";
import { connect } from "react-redux";
import { SIGNIN } from "../../redux/actions/action-creator";
import { CustomToast } from "../../helpers/CommonHelpers";
import { SliderButton } from "../../components/SliderButton";
import ServiceDisclaimer from "../../components/ServiceDisclaimer";
import LegalConsent,{ LEGAL_CONSENT_INITIAL, getLegalConsentError } from "../../components/LegalConsent";
import NetInfo from '@react-native-community/netinfo';
import useAPI from '../../helpers/useAPI';
import { startBackgroundLocation } from "../../helpers/LocationTracker";
import { startDomigoTracking } from "../../helpers/MainTracker";
import DomigoTracker from "../../helpers/MainTracker";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import auth from '@react-native-firebase/auth';
import appleAuth, { AppleButton } from '@invertase/react-native-apple-authentication';
import messaging from '@react-native-firebase/messaging';
import { checkActiveDeviceAfterLogin, saveCurrentDeviceId } from "../../helpers/deviceIdentity";

GoogleSignin.configure({
  webClientId: '354808270826-gns6qrt56geta1g46vv26j9l3n3jk415.apps.googleusercontent.com', // Firebase se
});


const LoginScreen = ({ navigation, signIn }) => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { callApi: callLoginApi, loading: loginLoading } = useAPI();
  const [netInfo, setNetInfo] = useState(true);
  const [buttonLoader, setButtonLoader] = useState(false);
  const [fcmtoken, setFcmtoken] = useState("");
  const [consent, setConsent] = useState(LEGAL_CONSENT_INITIAL);

  // Email, Google aur Apple teeno sign-in ke liye acceptance zaroori hai
  const hasLegalConsent = () => {
    const consentError = getLegalConsentError(consent);
    if (consentError) {
      CustomToast.show(consentError);
      return false;
    }
    return true;
  };

  const validateForm = () => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!netInfo) {
      CustomToast.show("No internet connection");
      return false;
    }
    if (!email.trim()) {
      CustomToast.show("Please enter email");
      return false;
    }
    if (!emailRegex.test(email.trim())) {
      CustomToast.show("Please enter a valid email");
      return false;
    }
    if (!password.trim()) {
      CustomToast.show("Please enter password");
      return false;
    }
      return true;
    // return hasLegalConsent();
  };

  const SignInUser = async () => {
    if (!validateForm()) return;

    setButtonLoader(true);
    const data = {
      email: email.trim(),
      password: password.trim(),
      deviceType: Platform.OS === "ios" ? "ios" : "android", // 👈 add
      deviceToken: fcmtoken || "123456", // 👈 redux se aa raha hai
      // deviceId nahi bhejte: backend login par active device overwrite kar deta hai, phir
      // naye phone par popup nahi aata. Active device sirf "Use this device" (PATCH) se badalta hai.
      // deviceId: await getDeviceIdForAuth(),
    };
    callLoginApi(signIn(data))
      .then(async (response) => {
        console.log('response--==>', response);
        setButtonLoader(false);
        if (response.message != 'Success') {

          CustomToast.show(response?.message ?? response?.error);
        } else {
          console.log('response', response.token);
          await saveCurrentDeviceId();
          await AsyncStorage.setItem('DOMIGO_TRACKING_ENABLED', '1');
          // Account doosre phone par active hai to popup + tracking nahi
          await checkActiveDeviceAfterLogin();
          DomigoTracker.startDomigoTracking(response.token);
          // const { started } = await DomigoTracker.startDomigoTracking();
          navigation.reset({
            index: 0,
            routes: [{ name: "Main" }],
          });
          CustomToast.show('Login Successfully');
        }
      })
      .catch(e => {
        setButtonLoader(false);
        CustomToast.show('something_went_wrong');
        console.log('Catch Error SignIn Screen = ', e);
      });
  }

  const signInWithGoogle = async () => {
    try {
      if (!netInfo) {
        CustomToast.show("No internet connection");
        return;
      }
      // if (!hasLegalConsent()) return;

      setButtonLoader(true);

      // Check Play Services
      await GoogleSignin.hasPlayServices({
        showPlayServicesUpdateDialog: true,
      });

      // Google Sign In
      const userInfo = await GoogleSignin.signIn();

      console.log("Google UserInfo => ", userInfo);

      if (!userInfo?.data?.idToken) {
        throw new Error("Google idToken not found");
      }

      // Firebase Login
      const googleCredential = auth.GoogleAuthProvider.credential(
        userInfo.data.idToken
      );

      const userCredential = await auth().signInWithCredential(
        googleCredential
      );

      const user = userCredential.user;

      console.log("Firebase User => ", user);

      // Backend Payload
      const payload = {
        email: user.email,
        type: "social",
        provider: "google",
        providerId: user.uid, // <-- Backend se confirm kar lena
        name: user.displayName || "",
        deviceType: Platform.OS,
        deviceToken: fcmtoken || "123456",
        // deviceId nahi bhejte: backend login par active device overwrite kar deta hai, phir
        // naye phone par popup nahi aata. Active device sirf "Use this device" (PATCH) se badalta hai.
        // deviceId: await getDeviceIdForAuth(),
      };

      console.log("Social Login Payload => ", payload);

      // Backend API
      const response = await callLoginApi(signIn(payload));

      console.log("Social Login Response => ", response);

      if (response.message !== "Success") {
        CustomToast.show(response?.message || "Login Failed");
        return;
      }

      await saveCurrentDeviceId();

      await AsyncStorage.setItem(
        "DOMIGO_TRACKING_ENABLED",
        "1"
      );

      // Account doosre phone par active hai to popup + tracking nahi
      await checkActiveDeviceAfterLogin();
      DomigoTracker.startDomigoTracking(response.token);

      navigation.reset({
        index: 0,
        routes: [{ name: "Main" }],
      });

      CustomToast.show("Login Successfully");

    } catch (error) {
      console.log("Google Login Error => ", error);

      CustomToast.show(
        error?.message || "Google Sign-In failed"
      );
    } finally {
      setButtonLoader(false);
    }
  };

  const signInWithApple = async () => {
    // Ignore repeat taps while a sign-in request is already in flight.
    if (buttonLoader) return;
    try {

      if (!netInfo) {
        CustomToast.show("No internet connection");
        return;
      }
      // if (!hasLegalConsent()) return;

      setButtonLoader(true);

      const appleAuthRequestResponse =
        await appleAuth.performRequest({
          requestedOperation: appleAuth.Operation.LOGIN,
          requestedScopes: [
            appleAuth.Scope.EMAIL,
            appleAuth.Scope.FULL_NAME,
          ],
        });

      const { identityToken, nonce } =
        appleAuthRequestResponse;

      if (!identityToken) {
        throw new Error("No Apple identity token");
      }

      const appleCredential =
        auth.AppleAuthProvider.credential(
          identityToken,
          nonce
        );

      const userCredential =
        await auth().signInWithCredential(
          appleCredential
        );

      const user = userCredential.user;

      const payload = {
        email: user.email,
        type: "social",
        provider: "apple",
        providerId: user.uid,
        name: user.displayName || "",
        deviceType: Platform.OS,
        deviceToken: fcmtoken || "123456",
        // deviceId nahi bhejte: backend login par active device overwrite kar deta hai, phir
        // naye phone par popup nahi aata. Active device sirf "Use this device" (PATCH) se badalta hai.
        // deviceId: await getDeviceIdForAuth(),
      };

      const response = await callLoginApi(signIn(payload));

      if (response.message !== "Success") {
        CustomToast.show(response.message);
        return;
      }

      await saveCurrentDeviceId();

      await AsyncStorage.setItem(
        "DOMIGO_TRACKING_ENABLED",
        "1"
      );

      // Account doosre phone par active hai to popup + tracking nahi
      await checkActiveDeviceAfterLogin();
      DomigoTracker.startDomigoTracking(response.token);

      navigation.reset({
        index: 0,
        routes: [{ name: "Main" }],
      });

      CustomToast.show("Login Successfully");

    } catch (error) {

      console.log(error);

      CustomToast.show(
        error?.message || "Apple Login Failed"
      );

    } finally {

      setButtonLoader(false);

    }
  };


React.useEffect(() => {
  initFCM();
}, []);

const initFCM = async () => {
  try {
    // Required on iOS
    await messaging().registerDeviceForRemoteMessages();

    const authStatus = await messaging().requestPermission();

    const enabled =
      authStatus === messaging.AuthorizationStatus.AUTHORIZED ||
      authStatus === messaging.AuthorizationStatus.PROVISIONAL;

    if (enabled) {
      const token = await messaging().getToken();
      console.log("FCM Token:", token);
      setFcmtoken(token);
    }
  } catch (e) {
    console.log("FCM Error:", e);
  }
};

  React.useEffect(() => {
    const unsubscribe = NetInfo.addEventListener(state => {
      setNetInfo(state.isConnected);
    });

    return () => unsubscribe();
  }, []);


  // const signInWithGoogle = async () => {
  //   try {
  //     if (!netInfo) {
  //       CustomToast.show("No internet connection");
  //       return;
  //     }

  //     setButtonLoader(true);

  //     await GoogleSignin.hasPlayServices({
  //       showPlayServicesUpdateDialog: true,
  //     });

  //     const userInfo = await GoogleSignin.signIn();

  //     console.log('Google userInfo 👉', userInfo);

  //     if (!userInfo.data.idToken) {
  //       throw new Error('idToken not received from Google');
  //     }

  //     const googleCredential =
  //       auth.GoogleAuthProvider.credential(userInfo.data.idToken);

  //     const userCredential =
  //       await auth().signInWithCredential(googleCredential);

  //     const firebaseToken = await userCredential.user.getIdToken();

  //     // await AsyncStorage.setItem('DOMIGO_TRACKING_ENABLED', '1');
  //     // DomigoTracker.startDomigoTracking(firebaseToken);

  //     // navigation.reset({
  //     //   index: 0,
  //     //   routes: [{ name: "Main" }],
  //     // });

  //     CustomToast.show("Google Login Success");
  //   } catch (error) {
  //     console.log("Google SignIn Error ❌", error);
  //     CustomToast.show(error.message || "Google Sign-In failed");
  //   } finally {
  //     setButtonLoader(false);
  //   }
  // };
  // const signInWithApple = async () => {
  //   try {
  //     if (!netInfo) {
  //       CustomToast.show("No internet connection");
  //       return;
  //     }

  //     setButtonLoader(true);

  //     // Perform Apple sign-in request
  //     const appleAuthRequestResponse = await appleAuth.performRequest({
  //       requestedOperation: appleAuth.Operation.LOGIN,
  //       requestedScopes: [
  //         appleAuth.Scope.EMAIL,
  //         appleAuth.Scope.FULL_NAME,
  //       ],
  //     });

  //     const { identityToken, nonce } = appleAuthRequestResponse;

  //     if (!identityToken) {
  //       throw new Error("Apple Sign-In failed - no identity token");
  //     }

  //     // Create Firebase credential with the nonce
  //     const appleCredential = auth.AppleAuthProvider.credential(
  //       identityToken,
  //       nonce
  //     );

  //     // Sign in to Firebase
  //     const userCredential = await auth().signInWithCredential(appleCredential);
  //     const firebaseToken = await userCredential.user.getIdToken();

  //     console.log("Apple User:", userCredential.user);

  //     // Here you can call your backend API with the firebaseToken
  //     // For example:
  //     // const response = await callLoginApi(signIn({ token: firebaseToken, provider: 'apple' }));

  //     // await AsyncStorage.setItem('DOMIGO_TRACKING_ENABLED', '1');
  //     // DomigoTracker.startDomigoTracking(firebaseToken);

  //     // navigation.reset({
  //     //   index: 0,
  //     //   routes: [{ name: "Main" }],
  //     // });

  //     CustomToast.show("Apple Login Success");

  //   } catch (error) {
  //     console.log("Apple SignIn Error ❌", error);

  //     if (error.code === 'auth/unknown') {
  //       CustomToast.show("Apple Sign-In configuration issue");
  //     } else {
  //       CustomToast.show(error.message || "Apple Sign-In failed");
  //     }
  //   } finally {
  //     setButtonLoader(false);
  //   }
  // };

  // const signInWithGoogle = async () => {
  //   if (!netInfo) {
  //     CustomToast.show("No internet connection");
  //     return;
  //   }

  //   try {
  //     setButtonLoader(true);

  //     // Android play services check
  //     await GoogleSignin.hasPlayServices({
  //       showPlayServicesUpdateDialog: true,
  //     });

  //     // Google sign-in
  //     const { idToken } = await GoogleSignin.signIn();

  //     // Firebase credential
  //     const googleCredential =
  //       auth.GoogleAuthProvider.credential(idToken);

  //     // Firebase login
  //     const userCredential = await auth().signInWithCredential(
  //       googleCredential
  //     );

  //     console.log('Google User:', userCredential.user);

  //     // OPTIONAL: token agar backend chahiye
  //     const firebaseToken = await userCredential.user.getIdToken();

  //     await AsyncStorage.setItem('DOMIGO_TRACKING_ENABLED', '1');
  //     DomigoTracker.startDomigoTracking(firebaseToken);

  //     navigation.reset({
  //       index: 0,
  //       routes: [{ name: "Main" }],
  //     });

  //     CustomToast.show("Login Successfully");
  //   } catch (error) {
  //     console.log('Google SignIn Error:', error);
  //     CustomToast.show("Google Sign-In failed");
  //   } finally {
  //     setButtonLoader(false);
  //   }
  // };


  return (
    <LinearGradient
      colors={["#9ab1fa", "#ffffff"]}
      start={{ x: 1, y: 0 }}
      end={{ x: 0.8, y: 0.4 }}
      locations={[0.05, 0.55]}
      style={styles.container}
    >
      <StatusBar barStyle="dark-content" backgroundColor="transparent" translucent />

      <SafeAreaView style={{ flex: 1 }}>
        <ScrollView
          contentContainerStyle={styles.innerContainer}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          automaticallyAdjustKeyboardInsets
        >
        <Text style={styles.welcomeTitle}>Welcome to{"\n"}DomiGo</Text>
        <Text style={styles.subtitle}>
          Modern residency tracking for a multi-location lifestyle.
        </Text>

        {/* Email Input */}
        <View style={styles.inputWrapper}>
          <Ionicons name="mail-outline" size={20} color="#666" style={styles.icon} />
          <TextInput
            placeholder="Email"
            placeholderTextColor="#777"
            style={{ ...styles.input, textTransform: 'lowercase' }}
            value={email}
            onChangeText={setEmail}
          />
        </View>

        {/* Password Input */}
        <View style={styles.inputWrapper}>
          <Ionicons name="lock-closed-outline" size={20} color="#666" style={styles.icon} />
          <TextInput
            placeholder="Password"
            placeholderTextColor="#777"
            style={styles.input}
            secureTextEntry
            value={password}
            onChangeText={setPassword}
          />
        </View>
        {/* <LegalConsent value={consent} onChange={setConsent} style={{ marginTop: 10 }} /> */}
        <View style={{ marginTop: 25, }} />
        <SliderButton
          isClickButton={true}
          onSubmit={() => {
            if (!netInfo) {
              CustomToast.show("No internet connection");
            } else {
              SignInUser();
            }
          }}
          buttonTitle={'LogIn'}
          loader={buttonLoader}
        />


        {/* <TouchableOpacity onPress={() => navigation.navigate('Main')} style={styles.loginBtn}>
          <Text style={styles.loginText}>Log in</Text>
        </TouchableOpacity> */}
        {/* <TouchableOpacity>
          <Text style={styles.forgotText}>Forgot Password?</Text>
        </TouchableOpacity> */}
        <View style={styles.divider} />

        <Text style={styles.footerText}>
          Don’t Have an Account?{" "}
        </Text>
        <SliderButton
          isClickButton={true}
          onSubmit={() => {
            navigation.navigate("Signup")
          }
          }
          btncolor={"#69BE7E"}
          buttonTitle={'Sign up'}
        />
        {/* <TouchableOpacity
          style={styles.signupBtn}
          onPress={() => navigation.navigate("Signup")}
        >
          <Text style={styles.signupText}>Sign up</Text>
        </TouchableOpacity> */}

        <Text style={styles.orText}>or Sign in with</Text>

        <View style={styles.socialContainer}>
          <TouchableOpacity onPress={signInWithGoogle}>
            <Image
              source={require("../../assets/image/google.png")}
              style={styles.socialIcon}
            />
          </TouchableOpacity>
         {/* <TouchableOpacity>
            <Image
              source={require("../../assets/image/facebook.png")}
              style={styles.socialIcon}
            />
          </TouchableOpacity> */}
          {Platform.OS !== 'ios' && (
            <TouchableOpacity onPress={signInWithApple}>
              <Image
                source={require("../../assets/image/apple.png")}
                style={styles.socialIcon}
              />
            </TouchableOpacity>
          )}
        </View>

        {/* Apple-provided "Sign in with Apple" button (HIG compliant) */}
        {Platform.OS === 'ios' && appleAuth.isSupported && (
          <AppleButton
            buttonStyle={AppleButton.Style.BLACK}
            buttonType={AppleButton.Type.SIGN_IN}
            cornerRadius={25}
            style={styles.appleButton}
            onPress={signInWithApple}
            testID="sign-in-with-apple-button"
          />
        )}

        <ServiceDisclaimer />
        </ScrollView>
      </SafeAreaView>
    </LinearGradient>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  // Content chhota ho to center me, lamba ho to scroll
  innerContainer: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 20,
    paddingVertical: 24,
  },
  welcomeTitle: {
    fontSize: 28,
    fontWeight: "700",
    color: "#000",
  },
  subtitle: {
    fontSize: 14,
    color: "#555",
    marginVertical: 10,
    lineHeight: 20,
  },
  inputWrapper: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F3F3F3",
    borderRadius: 25,
    paddingHorizontal: 15,
    height: 60,
    marginTop: 20,
  },
  icon: {
    marginRight: 10,
  },
  input: {
    flex: 1,
    fontSize: 16,
    color: "#000",
  },
  forgotText: {
    color: "#29A0DD",
    fontSize: 14,
    textAlign: "center",
    marginTop: 12,
  },
  loginBtn: {
    backgroundColor: "#29A0DD",
    borderRadius: 25,
    paddingVertical: 18,
    alignItems: "center",
    marginTop: 25,
  },
  loginText: {
    color: "#fff",
    fontSize: 17,
    fontWeight: "600",
  },
  divider: {
    height: 1,
    backgroundColor: "#ddd",
    marginVertical: 25,
  },
  footerText: {
    textAlign: "center",
    color: "#000",
    fontSize: 15,
    marginBottom: 10,
  },
  signupBtn: {
    backgroundColor: "#69BE7E",
    borderRadius: 25,
    paddingVertical: 18,
    alignItems: "center",
  },
  signupText: {
    color: "#fff",
    fontSize: 17,
    fontWeight: "600",
  },
  orText: {
    textAlign: "center",
    color: "#000",
    marginVertical: 20,
    fontSize: 15,
  },
  socialContainer: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 25,
  },
  socialIcon: {
    width: 40,
    height: 40,
    resizeMode: "contain",
  },
  // Native ASAuthorizationAppleIDButton needs an explicit size; cap the
  // width so it keeps Apple's proportions on iPad.
  appleButton: {
    width: "100%",
    maxWidth: 375,
    height: 48,
    alignSelf: "center",
    marginTop: 16,
  },
});
function mapStateToProps(state) {
  return {
    deviceToken: state.auth.deviceToken,
    userData: state.auth.userData,
  }
}

const mapDispatchToProps = {
  signIn: SIGNIN,
}
export default connect(mapStateToProps, mapDispatchToProps)(LoginScreen);
