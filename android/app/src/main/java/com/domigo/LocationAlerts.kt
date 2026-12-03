package com.gohome.domigo

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.location.LocationCompat
import androidx.core.location.LocationManagerCompat
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/**
 * Settings > Notifications > "Location" wali banner notifications. Ye app khud bhejta hai
 * (backend nahi), kyunki ye conditions sirf phone par pata chalti hain:
 *   1. Forget Something? Your location tracking disabled   -> GPS band / location permission nahi
 *   2. Your Location tracking is not set to always          -> background ("Allow all the time") permission nahi
 *   3. You have a missing location                          -> kal ke poore din koi location nahi aayi
 *   4. Oops! We detected Location spoofing                  -> mock/fake GPS location aayi
 *
 * Sirf tab bhejte hain jab user ne tracking chalu ki hai (logged in, active device) aur Settings me
 * "Location" toggle on hai. Har alert ka cooldown hai, taaki baar baar na aaye.
 * Har 6 ghante ek alarm (LocationAlertReceiver) chalta hai, jo app band hone par bhi permission
 * aur missing location check karta hai.
 */
object LocationAlerts {
    // 🧪 TESTING SWITCH: fake GPS / mock location se test karte waqt false karo (spoofing alert band).
    // Build dene se pehle wapas true karna mat bhoolna.
    private const val SPOOF_DETECTION_ENABLED = false

    private const val TAG = "LocationAlerts"
    private const val PREFS_NAME = "domigo_location"
    private const val CHANNEL_ID = "domigo_location_alerts"

    private const val PREF_ENABLED = "domigo_location_alerts_enabled"
    private const val PREF_TRACKING_ACTIVE = "domigo_location_alerts_tracking_active"
    private const val PREF_LAST_RECORDED_DAY = "domigo_location_alerts_last_recorded_day"
    private const val PREF_LAST_MISSING_ALERT_DAY = "domigo_location_alerts_last_missing_day"
    private const val PREF_LAST_SENT_PREFIX = "domigo_location_alerts_last_sent_"
    private const val PREF_NEXT_CHECK_AT = "domigo_location_alerts_next_check_at"

    private const val CHECK_REQUEST_CODE = 8890
    private const val CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000L
    private const val HOUR_MS = 60 * 60 * 1000L

    // Periodic (alarm wali) notifications raat me nahi; real-time events (GPS band kiya) kabhi bhi
    private const val QUIET_END_HOUR = 9
    private const val QUIET_START_HOUR = 21

    enum class Alert(
        val notificationId: Int,
        val title: String,
        val body: String,
        val cooldownMs: Long,
    ) {
        TRACKING_DISABLED(7101, "Forget Something?", "Your location tracking disabled", 12 * HOUR_MS),
        NOT_ALWAYS(7102, "Location Tracking", "Your Location tracking is not set to always", 24 * HOUR_MS),
        MISSING_LOCATION(7103, "Missing Location", "You have a missing location", 0L),
        SPOOFING(7104, "Oops!", "We detected Location spoofing", 6 * HOUR_MS),
    }

    private fun prefs(context: Context): SharedPreferences =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private fun today(): String = dayString(System.currentTimeMillis())

    private fun yesterday(): String =
        dayString(System.currentTimeMillis() - 24 * HOUR_MS)

    private fun dayString(timeMs: Long): String =
        SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date(timeMs))

    // ==================== JS / LocationModule se ====================

    // Settings ka "Location" toggle (JS GET/PATCH notification-preferences ke baad bhejta hai)
    fun setEnabled(context: Context, enabled: Boolean) {
        prefs(context).edit().putBoolean(PREF_ENABLED, enabled).apply()
        Log.d(TAG, "Location alerts enabled = $enabled")
        if (!enabled) {
            NotificationManagerCompat.from(context).apply {
                Alert.values().forEach { cancel(it.notificationId) }
            }
        }
    }

    // Tracking start (login) par true, stop / logout / inactive device par false
    fun setTrackingActive(context: Context, active: Boolean) {
        val wasActive = isTrackingActive(context)
        val editor = prefs(context).edit().putBoolean(PREF_TRACKING_ACTIVE, active)
        if (active && !wasActive) {
            // Naya start (login): logout ke dauraan wale din "missing" na gine jayein.
            // Pehle se chal rahi tracking ka restart (app open) is din ko reset nahi karta.
            editor.putString(PREF_LAST_RECORDED_DAY, today())
        }
        editor.apply()
        if (active) scheduleNextCheck(context) else cancelCheck(context)
    }

    // Har nayi location par (LocationModule ka listener)
    fun onLocation(context: Context, location: Location) {
        if (SPOOF_DETECTION_ENABLED && isMock(location)) {
            Log.w(TAG, "Mock location detected")
            notify(context, Alert.SPOOFING)
            return
        }
        val day = today()
        val p = prefs(context)
        if (p.getString(PREF_LAST_RECORDED_DAY, null) != day) {
            p.edit().putString(PREF_LAST_RECORDED_DAY, day).apply()
        }
    }

    // GPS / location provider band hone par turant
    fun onProviderDisabled(context: Context) {
        if (!isLocationOn(context)) notify(context, Alert.TRACKING_DISABLED)
    }

    // Permission na hone se tracking start nahi hui
    fun onPermissionMissing(context: Context) {
        notify(context, Alert.TRACKING_DISABLED)
    }

    // ==================== Periodic check (alarm) ====================

    fun runPeriodicCheck(context: Context) {
        if (!isTrackingActive(context)) return
        try {
            if (isQuietHours()) return
            when {
                !hasForegroundPermission(context) || !isLocationOn(context) ->
                    notify(context, Alert.TRACKING_DISABLED)
                !hasBackgroundPermission(context) ->
                    notify(context, Alert.NOT_ALWAYS)
            }
            checkMissingLocation(context)
        } finally {
            scheduleNextCheck(context, force = true)
        }
    }

    // Kal (ya usse pehle) se koi location nahi = kal ka din missing. Har missing din ke liye ek baar.
    private fun checkMissingLocation(context: Context) {
        val p = prefs(context)
        val lastRecorded = p.getString(PREF_LAST_RECORDED_DAY, null) ?: return
        val yesterday = yesterday()
        if (lastRecorded >= yesterday) return
        if (p.getString(PREF_LAST_MISSING_ALERT_DAY, null) == yesterday) return
        if (notify(context, Alert.MISSING_LOCATION)) {
            p.edit().putString(PREF_LAST_MISSING_ALERT_DAY, yesterday).apply()
        }
    }

    // force=false: agla check pehle se laga hai to use aage mat khiskao (warna har app open par
    // 6 ghante aage chala jata aur check kabhi chalta hi nahi). Alarm chalne / reboot par force=true.
    fun scheduleNextCheck(context: Context, force: Boolean = false) {
        try {
            val p = prefs(context)
            val now = System.currentTimeMillis()
            val pendingAt = p.getLong(PREF_NEXT_CHECK_AT, 0L)
            if (!force && pendingAt > now) return

            val nextAt = now + CHECK_INTERVAL_MS
            val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            alarmManager.setAndAllowWhileIdle(
                AlarmManager.RTC_WAKEUP,
                nextAt,
                checkPendingIntent(context),
            )
            p.edit().putLong(PREF_NEXT_CHECK_AT, nextAt).apply()
        } catch (e: Exception) {
            Log.e(TAG, "scheduleNextCheck failed: ${e.message}")
        }
    }

    private fun cancelCheck(context: Context) {
        try {
            val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            alarmManager.cancel(checkPendingIntent(context))
            prefs(context).edit().remove(PREF_NEXT_CHECK_AT).apply()
        } catch (e: Exception) {
            Log.e(TAG, "cancelCheck failed: ${e.message}")
        }
    }

    private fun checkPendingIntent(context: Context): PendingIntent =
        PendingIntent.getBroadcast(
            context,
            CHECK_REQUEST_CODE,
            Intent(context, LocationAlertReceiver::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

    // ==================== Conditions ====================

    fun isTrackingActive(context: Context): Boolean =
        prefs(context).getBoolean(PREF_TRACKING_ACTIVE, false)

    // Default true: JS app khulte hi backend ki asli value bhej deta hai
    private fun isEnabled(context: Context): Boolean =
        prefs(context).getBoolean(PREF_ENABLED, true)

    private fun isMock(location: Location): Boolean =
        try {
            LocationCompat.isMock(location)
        } catch (e: Exception) {
            false
        }

    private fun isLocationOn(context: Context): Boolean {
        val lm = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager ?: return true
        return LocationManagerCompat.isLocationEnabled(lm)
    }

    private fun hasForegroundPermission(context: Context): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED

    // Android 10 se pehle background permission alag nahi hoti
    private fun hasBackgroundPermission(context: Context): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.Q ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_BACKGROUND_LOCATION) ==
            PackageManager.PERMISSION_GRANTED

    private fun isQuietHours(): Boolean {
        val hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
        return hour < QUIET_END_HOUR || hour >= QUIET_START_HOUR
    }

    // ==================== Notification ====================

    // true = notification dikhayi gayi
    private fun notify(context: Context, alert: Alert): Boolean {
        if (!isTrackingActive(context) || !isEnabled(context)) return false

        val p = prefs(context)
        val now = System.currentTimeMillis()
        val lastSentKey = PREF_LAST_SENT_PREFIX + alert.name
        if (alert.cooldownMs > 0 && now - p.getLong(lastSentKey, 0L) < alert.cooldownMs) return false

        val manager = NotificationManagerCompat.from(context)
        if (!manager.areNotificationsEnabled()) {
            Log.w(TAG, "Notifications are disabled for the app, skipping ${alert.name}")
            return false
        }

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val channel = NotificationChannel(
                    CHANNEL_ID,
                    "Location Alerts",
                    NotificationManager.IMPORTANCE_HIGH,
                ).apply {
                    description = "Alerts about your location tracking"
                }
                (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager)
                    .createNotificationChannel(channel)
            }

            val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)?.apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra("type", "LOCATION_ALERT")
                putExtra("alert", alert.name)
            }
            val pendingIntent = launchIntent?.let {
                PendingIntent.getActivity(
                    context,
                    alert.notificationId,
                    it,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
                )
            }

            val notification = NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle(alert.title)
                .setContentText(alert.body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(alert.body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_REMINDER)
                .setAutoCancel(true)
                .apply { pendingIntent?.let { setContentIntent(it) } }
                .build()

            manager.notify(alert.notificationId, notification)
            p.edit().putLong(lastSentKey, now).apply()
            appendToInboxLog(context, alert, now)
            Log.d(TAG, "Sent ${alert.name}")
            return true
        } catch (e: SecurityException) {
            Log.e(TAG, "Notification permission missing: ${e.message}")
        } catch (e: Exception) {
            Log.e(TAG, "Failed to show ${alert.name}: ${e.message}")
        }
        return false
    }
}

// ==================== Notifications list (inbox) ====================
// Bheji gayi alerts yahan jama hoti hain. App khulne par JS inhe le kar POST notifications/v1 se
// backend ki Notifications list me daal deta hai (native se token refresh nahi hota, isliye JS).
private const val PREF_INBOX_LOG = "domigo_location_alerts_inbox_log"
private const val INBOX_LOG_MAX = 50

private val LocationAlerts.Alert.notificationKey: String
    get() = when (this) {
        LocationAlerts.Alert.TRACKING_DISABLED -> "LOCATION_TRACKING_DISABLED"
        LocationAlerts.Alert.NOT_ALWAYS -> "LOCATION_NOT_SET_TO_ALWAYS"
        LocationAlerts.Alert.MISSING_LOCATION -> "LOCATION_MISSING"
        LocationAlerts.Alert.SPOOFING -> "LOCATION_SPOOFING"
    }

@Synchronized
private fun appendToInboxLog(context: Context, alert: LocationAlerts.Alert, timeMs: Long) {
    try {
        val p = context.getSharedPreferences("domigo_location", Context.MODE_PRIVATE)
        val arr = org.json.JSONArray(p.getString(PREF_INBOX_LOG, "[]"))
        arr.put(org.json.JSONObject().apply {
            put("notificationKey", alert.notificationKey)
            put("title", alert.title)
            put("description", alert.body)
            put("timestamp", timeMs)
        })
        // Sirf aakhri INBOX_LOG_MAX rakho
        val trimmed = org.json.JSONArray()
        val start = maxOf(0, arr.length() - INBOX_LOG_MAX)
        for (i in start until arr.length()) trimmed.put(arr.get(i))
        p.edit().putString(PREF_INBOX_LOG, trimmed.toString()).apply()
    } catch (e: Exception) {
        Log.e("LocationAlerts", "appendToInboxLog failed: ${e.message}")
    }
}

// JS ke liye: jama alerts (JSON array string) lautao aur log khaali karo
@Synchronized
fun consumeLocationAlertInboxLog(context: Context): String {
    val p = context.getSharedPreferences("domigo_location", Context.MODE_PRIVATE)
    val value = p.getString(PREF_INBOX_LOG, "[]") ?: "[]"
    p.edit().remove(PREF_INBOX_LOG).apply()
    return value
}

// FCM push jab app khuli ho (foreground) tab Android khud nahi dikhata: JS ise call karta hai
private const val PUSH_CHANNEL_ID = "domigo_push_notifications"

fun showPushNotification(context: Context, title: String, body: String) {
    try {
        val manager = NotificationManagerCompat.from(context)
        if (!manager.areNotificationsEnabled()) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                PUSH_CHANNEL_ID,
                "Notifications",
                NotificationManager.IMPORTANCE_HIGH,
            )
            (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager)
                .createNotificationChannel(channel)
        }
        val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)?.apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra("type", "PUSH_NOTIFICATION")
        }
        val id = (System.currentTimeMillis() % Int.MAX_VALUE).toInt()
        val pendingIntent = launchIntent?.let {
            PendingIntent.getActivity(context, id, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        }
        val notification = NotificationCompat.Builder(context, PUSH_CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .apply { pendingIntent?.let { setContentIntent(it) } }
            .build()
        manager.notify(id, notification)
    } catch (e: SecurityException) {
        Log.e("LocationAlerts", "Notification permission missing: ${e.message}")
    } catch (e: Exception) {
        Log.e("LocationAlerts", "showPushNotification failed: ${e.message}")
    }
}

// Har 6 ghante ka alarm (app band ho tab bhi chalta hai)
class LocationAlertReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        LocationAlerts.runPeriodicCheck(context.applicationContext)
    }
}
