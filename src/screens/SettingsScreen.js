import React, { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Switch,
  Alert,
  ActivityIndicator,
  Platform,
} from "react-native";
import Ionicons from "react-native-vector-icons/Ionicons";
import MaterialIcons from "react-native-vector-icons/MaterialIcons";
import AntDesign from "react-native-vector-icons/AntDesign";
import SimpleLineIcons from "react-native-vector-icons/SimpleLineIcons";
import Header from "../components/Header";
import colors from "../theme/colors";
import { useNavigation } from "@react-navigation/native";
import LinearGradient from "react-native-linear-gradient";
import { SafeAreaView } from "react-native-safe-area-context";
import { ICON_AppTheme, ICON_File_dock, ICON_Language, ICON_Lock, ICON_Menu, ICON_syncdata } from "../assets/svgicon";
import { useDispatch } from "react-redux";
import { LOGOUT, CLEAR_USER_SUBSCRIPTION, DELETE_ACCOUNT, GET_NOTIFICATION_PREFERENCES, UPDATE_NOTIFICATION_PREFERENCE, SEND_TEST_PUSH_NOTIFICATION } from "../redux/actions/action-creator";
import messaging from "@react-native-firebase/messaging";
import { CustomToast } from "../helpers/CommonHelpers";
import { stopDomigoTracking } from "../helpers/MainTracker";
import DomigoTracker from "../helpers/MainTracker";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFeatureAccess } from "../hooks/useFeatureAccess";
import { applyNotificationPreference, applyNotificationPreferences } from "../helpers/notificationPreferences";

// Backend sirf key/label/type/enabled bhejta hai; icon aur subtitle yahan se aate hain
const NOTIFICATION_PREF_META = {
  location: { icon: 'location-outline', subtitle: 'Tracking disabled, missing location or spoofing alerts' },
  trips: { icon: 'airplane-outline', subtitle: 'State boundary crossings and alert locations' },
  threshold_alerts: { icon: 'warning-outline', subtitle: 'Days left before state residency thresholds' },
  data: { icon: 'analytics-outline', subtitle: 'Readiness score changes and missing data' },
  residency_records: { icon: 'document-text-outline', subtitle: 'Missing residency proof documents' },
};

// Inactivity ka toggle nahi chahiye; backend ise agle push me hata dega, tab tak yahan chhupa rahega
const HIDDEN_PREF_KEYS = ['inactivity'];

export default function SettingsScreen() {
  const dispatch = useDispatch();
  const [notificationPrefs, setNotificationPrefs] = useState([]);
  const [prefsLoading, setPrefsLoading] = useState(true);
  const [updatingKeys, setUpdatingKeys] = useState({});
  const [syncData, setSyncData] = useState(true);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const navigation = useNavigation();
  const { plan, isTrial, trialDaysLeft } = useFeatureAccess();

  const loadNotificationPrefs = useCallback(async () => {
    setPrefsLoading(true);
    try {
      const result = await dispatch(GET_NOTIFICATION_PREFERENCES());
      applyNotificationPreferences(result);
      setNotificationPrefs(
        (Array.isArray(result) ? result : []).filter(
          (p) => !HIDDEN_PREF_KEYS.includes(p?.preferenceKey)
        )
      );
    } catch (e) {
      CustomToast.show(e?.message || 'Unable to load notification settings');
    } finally {
      setPrefsLoading(false);
    }
  }, [dispatch]);

  useEffect(() => {
    loadNotificationPrefs();
  }, [loadNotificationPrefs]);

  // Optimistic update: switch turant badlo, API fail ho to purani value wapas
  const [sendingTestPush, setSendingTestPush] = useState(false);
  const sendTestPush = async () => {
    setSendingTestPush(true);
    try {
      const deviceToken = await messaging().getToken();
      await dispatch(
        SEND_TEST_PUSH_NOTIFICATION({
          deviceToken,
          deviceType: Platform.OS === 'ios' ? 'ios' : 'android',
          title: 'DomiGO test',
          body: 'Push notifications are working on this device.',
          data: { type: 'TEST_NOTIFICATION' },
        })
      );
      CustomToast.show('Test push sent');
    } catch (e) {
      CustomToast.show(e?.error || e?.message || 'Unable to send test push');
    } finally {
      setSendingTestPush(false);
    }
  };

  const toggleNotificationPref = async (preferenceKey, enabled) => {
    const setEnabled = (value) =>
      setNotificationPrefs((prev) =>
        prev.map((p) => (p.preferenceKey === preferenceKey ? { ...p, enabled: value } : p))
      );
    setEnabled(enabled);
    setUpdatingKeys((prev) => ({ ...prev, [preferenceKey]: true }));
    try {
      await dispatch(UPDATE_NOTIFICATION_PREFERENCE(preferenceKey, enabled));
      // "Location" ke notifications app khud bhejta hai: native ko bhi batao
      applyNotificationPreference(preferenceKey, enabled);
    } catch (e) {
      setEnabled(!enabled);
      CustomToast.show(e?.message || 'Unable to update notification setting');
    } finally {
      setUpdatingKeys((prev) => ({ ...prev, [preferenceKey]: false }));
    }
  };

  const getSubscriptionSubtitle = () => {
    if (isTrial) return `Free Trial - ${trialDaysLeft} day${trialDaysLeft !== 1 ? 's' : ''} left`;
    if (plan === 'lite') return 'Lite Plan (Active)';
    if (plan === 'full') return 'Full Plan (Active)';
    return 'Choose a plan';
  };

  const handleDeleteAccount = async () => {
    if (deletingAccount) return;
    setDeletingAccount(true);
    try {
      await dispatch(DELETE_ACCOUNT());
      await AsyncStorage.removeItem('DOMIGO_TRACKING_ENABLED');
      DomigoTracker.stopDomigoTracking();
      DomigoTracker.clearUserData();
      CustomToast.show('Account deleted successfully');
      navigation.reset({
        index: 0,
        routes: [{ name: "Login" }],
      });
    } catch (e) {
      setDeletingAccount(false);
      CustomToast.show(e?.message || 'Unable to delete your account right now. Please try again.');
    }
  };

  const confirmDeleteAccount = () => {
    Alert.alert(
      'Delete Account?',
      'Deleting your account will permanently remove your account and associated data. This action cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete Account', style: 'destructive', onPress: handleDeleteAccount },
      ],
      { cancelable: true }
    );
  };
  return (
    <LinearGradient
      colors={["#9ab1fa", "#ffffff"]}
      start={{ x: 1, y: 0 }}
      end={{ x: 0.8, y: 0.4 }}
      locations={[0.05, 0.55]}
      style={styles.container}
    >
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.container}>
        <Header title={'Settings'} navigation={navigation} />
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 40 }}
        >
          <Text style={styles.sectionTitle}>General</Text>
          <View style={styles.card}>
            {/* Profile (pehle "Menu" tha): wahi screen khulti hai jisme profile, password, locations hain */}
            <TouchableOpacity style={styles.row} onPress={() => navigation.navigate('Menu')}>
              <View style={styles.rowLeft}>
                <Ionicons name="person-circle-outline" size={24} color={colors.primary} />
                <View style={{ width: '100%' }}>
                  <Text style={styles.title}>Profile</Text>
                  <Text style={styles.subtitle}>Manage your profile, password & locations</Text>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#999" />
            </TouchableOpacity>
            {/* Poori row tappable (pehle sirf andar wala hissa tap hota tha, chevron nahi) */}
            <TouchableOpacity style={styles.row} onPress={() => navigation.navigate('ResidencyHistory')}>
              <View style={styles.rowLeft}>
                <ICON_File_dock height={24} width={24} />
                <View style={{ width: '100%' }}>
                  <Text style={styles.title}>Residency Records</Text>
                  <Text style={styles.subtitle}>Manage Residency Records</Text>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#999" />
            </TouchableOpacity>
            <TouchableOpacity style={styles.row} onPress={() => navigation.navigate('ComplianceScore')}>
              <View style={styles.rowLeft}>
                <Ionicons name="shield-checkmark-outline" size={24} color={colors.primary} />
                <View style={{ width: '100%' }}>
                  <Text style={styles.title}>Readiness Score</Text>
                  <Text style={styles.subtitle}>See how your score is calculated</Text>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#999" />
            </TouchableOpacity>
            <TouchableOpacity style={styles.row} onPress={() => navigation.navigate('ReportsExport')}>
              <View style={styles.rowLeft}>
                <ICON_File_dock height={24} width={24} />
                <View>
                  <Text style={styles.title}>Reports and Exports</Text>
                  <Text style={styles.subtitle}>
                    Download your complete residency record
                  </Text>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#999" />
            </TouchableOpacity>
            <TouchableOpacity style={styles.row} onPress={() => navigation.navigate('SubscriptionScreen')}>
              <View style={styles.rowLeft}>
                <Ionicons name="card-outline" size={24} color={colors.primary} />
                <View style={{ width: '100%' }}>
                  <Text style={styles.title}>Subscription</Text>
                  <Text style={styles.subtitle}>{getSubscriptionSubtitle()}</Text>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#999" />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.row}
              onPress={async () => {
                dispatch(LOGOUT());
                dispatch(CLEAR_USER_SUBSCRIPTION());
                await AsyncStorage.removeItem('DOMIGO_TRACKING_ENABLED');
                CustomToast.show('LogOut User Successfully');
                DomigoTracker.stopDomigoTracking();
                DomigoTracker.clearUserData();
                navigation.reset({
                  index: 0,
                  routes: [{ name: "Login" }],
                });
              }}
            >
              <View style={styles.rowLeft}>

                <Ionicons name="log-out-outline" size={24} color="#d9534f" />
                <View style={{ width: '100%' }}>
                  <Text style={[styles.title]}>Logout</Text>
                  <Text style={[styles.subtitle]}>
                    Sign out from your account
                  </Text>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#999" />
            </TouchableOpacity>
            {/* <TouchableOpacity style={styles.row}>
              <View style={styles.rowLeft}>
                <ICON_Language height={24} width={24} />
                <View style={{ width: '100%' }}>
                  <Text style={styles.title}>Language</Text>
                  <Text style={styles.subtitle}>English (US)</Text>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#999" />
            </TouchableOpacity>

            <TouchableOpacity style={styles.row}>
              <View style={styles.rowLeft}>
                <ICON_AppTheme height={24} width={24} />
                <View style={{ width: '100%' }}>
                  <Text style={styles.title}>App Theme</Text>
                  <Text style={styles.subtitle}>System Default</Text>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#999" />
            </TouchableOpacity> */}
          </View>

          <Text style={styles.sectionTitle}>Notifications</Text>
          <View style={styles.card}>
            {prefsLoading ? (
              <ActivityIndicator style={{ paddingVertical: 16 }} color={colors.primary} />
            ) : notificationPrefs.length === 0 ? (
              <TouchableOpacity style={styles.row} onPress={loadNotificationPrefs}>
                <Text style={styles.subtitle}>Unable to load notification settings. Tap to retry.</Text>
              </TouchableOpacity>
            ) : (
              notificationPrefs.map((pref) => {
                const meta = NOTIFICATION_PREF_META[pref.preferenceKey] || {};
                return (
                  <View key={pref.preferenceKey} style={styles.row}>
                    <View style={styles.rowLeft}>
                      <Ionicons
                        name={meta.icon || 'notifications-outline'}
                        size={24}
                        color={colors.primary}
                      />
                      <View>
                        <Text style={styles.title}>{pref.label}</Text>
                        <Text style={styles.subtitle}>
                          {meta.subtitle ||
                            (pref.type === 'BANNER'
                              ? 'Banner alerts on your device'
                              : 'Shown in your notification list')}
                        </Text>
                      </View>
                    </View>
                    <Switch
                      value={!!pref.enabled}
                      onValueChange={(value) => toggleNotificationPref(pref.preferenceKey, value)}
                      disabled={!!updatingKeys[pref.preferenceKey]}
                      trackColor={{ false: "#ccc", true: '#65C466' }}
                      thumbColor={"#fff"}
                    />
                  </View>
                );
              })
            )}
            {/* Sirf development build: backend push API se is phone par test notification */}
            {/*  {__DEV__ && (
              <TouchableOpacity style={styles.row} onPress={sendTestPush} disabled={sendingTestPush}>
                <View style={styles.rowLeft}>
                  <Ionicons name="paper-plane-outline" size={24} color={colors.primary} />
                  <View>
                    <Text style={styles.title}>Send Test Push (dev)</Text>
                    <Text style={styles.subtitle}>Sends a push to this device via the backend</Text>
                  </View>
                </View>
                {sendingTestPush ? (
                  <ActivityIndicator color={colors.primary} />
                ) : (
                  <Ionicons name="chevron-forward" size={18} color="#999" />
                )}
              </TouchableOpacity>
            )}
              */}
          </View>

          <Text style={styles.sectionTitle}>Data & Privacy</Text>
          <View style={styles.card}>
            {/* <View style={styles.row}>
              <View style={styles.rowLeft}>
                <ICON_syncdata height={24} width={24} />
                <View>
                  <Text style={styles.title}>Sync Data</Text>
                  <Text style={styles.subtitle}>
                    Automatically sync residency data across devices
                  </Text>
                </View>
              </View>
              <Switch
                value={syncData}
                onValueChange={setSyncData}
                trackColor={{ false: "#ccc", true: '#65C466' }}
                thumbColor={"#fff"}
              />
            </View> */}



            <TouchableOpacity style={styles.row}
              onPress={() => navigation.navigate("PrivacyPolicyScreen")}>
              <View style={styles.rowLeft}>
                <ICON_Lock height={24} width={24} />
                <View>
                  <Text style={styles.title}>Privacy Policy</Text>
                  <Text style={styles.subtitle}>
                    Review our data handling and privacy guidelines
                  </Text>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#999" />
            </TouchableOpacity>
            <TouchableOpacity style={styles.row}
              onPress={() => navigation.navigate("TermsOfUseScreen")}>
              <View style={styles.rowLeft}>
                <Ionicons name="document-text-outline" size={24} color={colors.primary} />
                <View>
                  <Text style={styles.title}>Terms of Use</Text>
                  <Text style={styles.subtitle}>
                    Review the terms and subscription agreement (EULA)
                  </Text>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#999" />
            </TouchableOpacity>
            <TouchableOpacity style={styles.row}
              onPress={() => navigation.navigate("HelpSupportScreen")}>
              <View style={styles.rowLeft}>
                {/* <ICON_Lock height={24} width={24} /> */}
              <MaterialIcons name="support-agent" size={24} color={colors.primary} />
                <View>
                  <Text style={styles.title}>Help & Support</Text>
                  <Text style={styles.subtitle}>
                  Get the help you need, right when you need it
                  </Text>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#999" />
            </TouchableOpacity>
            <TouchableOpacity style={styles.row}
              onPress={() => navigation.navigate("AboutUsScreen")}>
              <View style={styles.rowLeft}>
                {/* <ICON_Lock height={24} width={24} /> */}
              {/* <AntDesign name="exclamation-circle" size={24} color={colors.primary} /> */}
              <SimpleLineIcons name="exclamation" size={24} color={colors.primary} />
                <View>
                  <Text style={styles.title}>AboutUs</Text>
                  <Text style={styles.subtitle}>
                  Get the help you need, right when you need it
                  </Text>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#999" />
            </TouchableOpacity>
            {/* <TouchableOpacity
              style={styles.row}
              onPress={async () => {
                dispatch(LOGOUT());
                await AsyncStorage.removeItem('DOMIGO_TRACKING_ENABLED');
                CustomToast.show('LogOut User Successfully');
                DomigoTracker.stopDomigoTracking();
                navigation.reset({
                  index: 0,
                  routes: [{ name: "Login" }],
                });
              }}
            >
              <View style={styles.rowLeft}>

                <Ionicons name="log-out-outline" size={24} color="#d9534f" />
                <View style={{ width: '100%' }}>
                  <Text style={[styles.title]}>Logout</Text>
                  <Text style={[styles.subtitle]}>
                    Sign out from your account
                  </Text>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#999" />
            </TouchableOpacity> */}
            <TouchableOpacity
              style={[styles.row, { borderBottomWidth: 0 }]}
              disabled={deletingAccount}
              onPress={confirmDeleteAccount}
            >
              <View style={styles.rowLeft}>
                <Ionicons name="trash-outline" size={24} color="#d9534f" />
                <View style={{ width: '100%' }}>
                  <Text style={[styles.title, { color: "#d9534f" }]}>Delete Account</Text>
                  <Text style={styles.subtitle}>
                    Permanently delete your account and all associated data
                  </Text>
                </View>
              </View>
              {deletingAccount ? (
                <ActivityIndicator size="small" color="#d9534f" />
              ) : (
                <Ionicons name="chevron-forward" size={18} color="#999" />
              )}
            </TouchableOpacity>
          </View>
        </ScrollView>
      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    // backgroundColor: "#fff",
  },
  header: {
    fontSize: 16,
    fontWeight: "600",
    marginHorizontal: 16,
    marginVertical: 12,
    color: "#000",
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: "600",
    color: "#000",
    marginTop: 10,
    marginHorizontal: 16,
  },
  card: {
    backgroundColor: "#fff",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#eee",
    marginHorizontal: 16,
    marginTop: 8,
    overflow: "hidden",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 12,
    paddingHorizontal: 15,
    borderBottomWidth: 1,
    borderBottomColor: "#f2f2f2",

  },
  rowLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,

  },
  title: {
    fontSize: 14,
    fontWeight: "500",
    color: "#000",
  },
  subtitle: {
    fontSize: 12,
    color: "#777",
    marginTop: 2,
    maxWidth: "90%",

  },
});
