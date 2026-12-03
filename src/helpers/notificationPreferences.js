import DomigoTracker from './MainTracker';

// Settings > Notifications ki wo preferences jinke notifications app khud (native) bhejta hai.
// Baaki (trips, threshold_alerts, data, residency_records) backend bhejta hai, unhe yahan kuch
// karne ki zaroorat nahi.
export const LOCATION_PREFERENCE_KEY = 'location';

// GET / PATCH notification-preferences ke baad call karo: "location" toggle native tak pahunchao
export const applyNotificationPreference = (preferenceKey, enabled) => {
  if (preferenceKey === LOCATION_PREFERENCE_KEY) {
    DomigoTracker.setLocationAlertsEnabled(enabled);
  }
};

// GET notification-preferences ki poori list se
export const applyNotificationPreferences = (preferences) => {
  (Array.isArray(preferences) ? preferences : []).forEach((pref) => {
    if (pref?.preferenceKey) applyNotificationPreference(pref.preferenceKey, !!pref.enabled);
  });
};
