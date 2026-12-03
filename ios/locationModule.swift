import BackgroundTasks
import CoreLocation
import Foundation
import Network
import React
import UIKit
import UserNotifications

@objc(LocationTracker)
class LocationTracker: RCTEventEmitter, CLLocationManagerDelegate {

  private var locationManager: CLLocationManager!
  private var isTracking = false
  private var config: [String: Any] = [:]
  private var lastState: String = ""
  private var lastApiTime: TimeInterval = 0
  private let FOUR_HOURS_IN_SECONDS: TimeInterval = 4 * 60 * 60  // 4 hours in seconds
  private var lastHoursApiTime: TimeInterval = 0
  private let HOURS_API_INTERVAL: TimeInterval = 4 * 60 * 60
  private var previousLat: Double?
  private var previousLng: Double?
  private var previousCity: String = ""
  private var previousStateName: String = ""
  private var previousEnterTime: TimeInterval = 0
  private let geocoder = CLGeocoder()
  private var isGeocoding = false
  private var backgroundProcessing = false
  private let locationQueue = DispatchQueue(label: "com.domigo.location.processing", qos: .utility)

  private var lastTripKey: String = ""
  private let LAST_TRIP_KEY = "LocationTracker_lastTripKey"

    // MARK: - County Tracking (NEW)
  private var previousCountyFips: String = ""
  private var previousCountyName: String = ""
  private var previousCountyEnterTime: TimeInterval = 0

  private var previousDetectedCity: String = ""
  private var previousCityEnterTime: TimeInterval = 0
  private var currentStateName: String = ""
  private var lastLocationPingTime: TimeInterval = 0
  private var lastSentState: String = ""

  private var lastCityChangeKey: String = ""
  private var countyChangeDetectedTime: TimeInterval = 0

  private let MIN_COUNTY_STAY_MS: TimeInterval = 3000
  
  
  // MARK: - Network Monitoring
  private let monitor = NWPathMonitor()
  private let monitorQueue = DispatchQueue(label: "com.domigo.network.monitor")
  private var isConnected = true

  // MARK: - State transition properties (to match Android)
  private var isTransitionInProgress = false
  private var stateChangeDetectedTime: TimeInterval = 0

  // MARK: - Deduplication Properties
  private var lastTripProcessedTime: TimeInterval = 0
  private let TRIP_COOLDOWN_SECONDS: TimeInterval = 60
  private var isInitialStateLoaded = false
  private var isProcessingTrip = false
  private var pendingLocations: [CLLocation] = []
  private var isProcessingPending = false

  // UserDefaults for persistence
  private let defaults = UserDefaults.standard
  private let sharedDefaults = UserDefaults(suiteName: "group.com.domigo.app")
  private let LAST_STATE_KEY = "LocationTracker_lastState"
  private let LAST_API_TIME_KEY = "LocationTracker_lastApiTime"
  private let PREVIOUS_LAT_KEY = "LocationTracker_previousLat"
  private let PREVIOUS_LNG_KEY = "LocationTracker_previousLng"
  private let PREVIOUS_CITY_KEY = "LocationTracker_previousCity"
  private let PREVIOUS_STATE_KEY = "LocationTracker_previousState"
  private let PREVIOUS_ENTER_TIME_KEY = "LocationTracker_previousEnterTime"
  private let LAST_TRIP_TIME_KEY = "LocationTracker_lastTripTime"
  private let INITIAL_STATE_LOADED_KEY = "LocationTracker_initialStateLoaded"
  private let BACKGROUND_LOCATION_KEY = "LatestBackgroundLocation"
  private let CURRENT_STATE_NAME_KEY = "LocationTracker_currentStateName"
  private let PREVIOUS_COUNTY_FIPS_KEY = "LocationTracker_previousCountyFips"
  private let PREVIOUS_COUNTY_NAME_KEY = "LocationTracker_previousCountyName"
  private let PREVIOUS_COUNTY_ENTER_TIME_KEY = "LocationTracker_previousCountyEnterTime"
  private let PREVIOUS_DETECTED_CITY_KEY = "LocationTracker_previousDetectedCity"
  private let PREVIOUS_CITY_ENTER_TIME_KEY = "LocationTracker_previousCityEnterTime"
  private let LAST_LOCATION_PING_TIME_KEY = "LocationTracker_lastLocationPingTime"
  private let LAST_SENT_STATE_KEY = "LocationTracker_lastSentState"
  private let LOCATION_PING_INTERVAL_MS: TimeInterval = 15 * 60 * 1000

  private var lastGeocodeTime: TimeInterval = 0
  private let GEOCODE_INTERVAL: TimeInterval = 45 * 60  // 45 minutes

  // Geofencing config
  private var geofencingMode: String = ""
  private var geofencingCountry: String = ""

  // Phase 1 kill switch for city/county change detection. Set via JS setConfig.
  // When false (default), no city_change events are emitted regardless of GPS input.
  // Must stay false until the backend filters kind='city_change' from trip-count queries.
  private var cityChangeEventsEnabled: Bool = false

  private var geoJsonFeatures: [[String: Any]]? = nil

  // Phase 2: per-state county cache. Lazily populated; avoids re-reading counties/<FIPS>.json on every tick.
  private var countyFeatureCache: [String: [[String: Any]]] = [:]
  private var cityFeatureCache: [String: [[String: Any]]] = [:]

  // Result structs for state/county detection — carry both FIPS and name so callers
  // can key county files on FIPS without re-running state detection.
  struct StateMatch { let fips: String?; let name: String; let countryCode: String }
  struct CountyMatch { let fips: String; let name: String }
  struct CanadianProvince {
    let code: String
    let name: String
    let minLng: Double
    let minLat: Double
    let maxLng: Double
    let maxLat: Double
  }

  private let canadianProvinceBounds: [CanadianProvince] = [
    CanadianProvince(code: "YT", name: "Yukon", minLng: -141.1, minLat: 60.0, maxLng: -123.7, maxLat: 69.8),
    CanadianProvince(code: "NT", name: "Northwest Territories", minLng: -136.6, minLat: 60.0, maxLng: -101.9, maxLat: 78.9),
    CanadianProvince(code: "NU", name: "Nunavut", minLng: -121.0, minLat: 60.0, maxLng: -52.0, maxLat: 84.0),
    CanadianProvince(code: "BC", name: "British Columbia", minLng: -139.2, minLat: 48.2, maxLng: -114.0, maxLat: 60.1),
    CanadianProvince(code: "AB", name: "Alberta", minLng: -120.1, minLat: 48.9, maxLng: -109.9, maxLat: 60.1),
    CanadianProvince(code: "SK", name: "Saskatchewan", minLng: -110.1, minLat: 48.9, maxLng: -101.2, maxLat: 60.1),
    CanadianProvince(code: "MB", name: "Manitoba", minLng: -102.1, minLat: 48.9, maxLng: -88.8, maxLat: 60.1),
    CanadianProvince(code: "NL", name: "Newfoundland and Labrador", minLng: -67.9, minLat: 46.5, maxLng: -52.0, maxLat: 60.6),
    CanadianProvince(code: "ON", name: "Ontario", minLng: -95.3, minLat: 41.5, maxLng: -74.2, maxLat: 56.9),
    CanadianProvince(code: "QC", name: "Quebec", minLng: -79.9, minLat: 44.8, maxLng: -57.0, maxLat: 62.7),
    CanadianProvince(code: "NB", name: "New Brunswick", minLng: -69.2, minLat: 44.5, maxLng: -63.7, maxLat: 48.2),
    CanadianProvince(code: "NS", name: "Nova Scotia", minLng: -66.6, minLat: 43.2, maxLng: -59.5, maxLat: 47.2),
    CanadianProvince(code: "PE", name: "Prince Edward Island", minLng: -64.7, minLat: 45.8, maxLng: -61.8, maxLat: 47.1),
  ]

  // Offline queue
  private let OFFLINE_QUEUE_KEY = "LocationTracker_offlineTripQueue"
  private let MAX_OFFLINE_RETRIES = 5
  private let LAST_TRACKED_DATE_KEY = "LocationTracker_lastTrackedDate"
  // Account that owns the offline queue + persisted tracking state on this device.
  private let ACTIVE_USER_ID_KEY = "LocationTracker_activeUserId"
  private let DEVICE_INACTIVE_KEY = "LocationTracker_deviceInactive"
  // Backup: user ka last confirmed state. resetUserTrackingData() isse clear NAHI karta, taaki
  // tracking state reset hone ke baad (logout/login, device switch) state change miss na ho.
  private let LAST_CONFIRMED_STATE_KEY = "LocationTracker_lastConfirmedState"
  // JS ka config (token, mode...) save rehta hai, taaki app kill ke baad background relaunch par
  // JS ke setConfig se pehle aayi location bhi sahi (local_native) path se process ho.
  private let SAVED_CONFIG_KEY = "LocationTracker_savedConfig"
  private let TRACKING_ACTIVE_KEY = "LocationTracker_trackingActive"
  // "userId|yyyy-MM-dd": is user ka aaj ka starting day ban chuka hai (din me ek hi baar bane)
  private let LAST_MISSING_DAY_KEY = "LocationTracker_lastMissingDay"
  // Config (token/mode) ready nahi tha tab aayi aakhri location; setConfig ke baad process hoti hai
  private var unconfiguredPendingLocation: CLLocation?

  // MARK: - Real-time Check Properties
  private var lastRealTimeCheck: TimeInterval = 0
  private let REAL_TIME_CHECK_INTERVAL: TimeInterval = 60
  private var realTimeTimer: Timer?
  private var lastKnownLocation: CLLocation?
  
  // MARK: - Event Listener Properties
  private var hasListeners = false
  
  // MARK: - Timer Management
  private var midnightCheckTimer: DispatchSourceTimer?
  private let midnightCheckQueue = DispatchQueue(label: "com.domigo.midnight.check", qos: .background)

  override init() {
    super.init()
    print("📍 LocationTracker initialized")

    restoreSavedConfig()
    setupNetworkMonitoring()
    setupLocationManager()
    loadPersistedState()

    // App kill ke baad relaunch: tracking chalu thi to JS ka wait kiye bina continuous updates
    // shuru karo (sirf significant-change se beech ki county/city chhoot sakti hai)
    if defaults.bool(forKey: TRACKING_ACTIVE_KEY) && hasAuthToken() && !deviceInactive {
      startLocationUpdates()
    }
    
    // Initialize missing day tracking
    initializeMissingDayTracking()

    // Start real-time checking
    startRealTimeChecking()

    DispatchQueue.main.asyncAfter(deadline: .now() + 2.0) {
      self.checkForPendingBackgroundLocations()
    }
    
    // Listen for background task notifications from AppDelegate
    NotificationCenter.default.addObserver(
      self,
      selector: #selector(handleMissingDayBackgroundNotification),
      name: NSNotification.Name("PerformMissingDayCheck"),
      object: nil
    )
  }

  // MARK: - RCTEventEmitter Overrides
  override func startObserving() {
    hasListeners = true
    print("👂 LocationTracker started observing")
  }

  override func stopObserving() {
    hasListeners = false
    print("👂 LocationTracker stopped observing")
  }

  override func supportedEvents() -> [String]! {
    return [
      "onLocationChanged",
      "onAddressResolved",
      "onApiSuccess",
      "onLocationError",
      "onHoursApiSuccess",
      "onHoursApiError",
      "onLocationStatus",
      "onTripApiResponse",
      "onTripApiError",
      "onCityChangeDetected",
      "onCityChangeDebug",
      "onBackgroundLocationProcessed",
      "onDeviceInactive"
    ]
  }

  // MARK: - Active device check
  // Server ne "This device is not active for this user." bola to true. Tab is phone se koi
  // location/trip API call nahi jaati. UserDefaults me hai taaki app relaunch par bhi rahe.
  private var deviceInactive: Bool {
    get { defaults.bool(forKey: DEVICE_INACTIVE_KEY) }
    set { defaults.set(newValue, forKey: DEVICE_INACTIVE_KEY) }
  }

  // DomiGo API response me inactive device message mila to tracking band karo aur JS ko batao
  private func checkInactiveDevice(_ data: Data?) {
    guard let data = data,
      let text = String(data: data, encoding: .utf8),
      text.range(of: "device is not active", options: .caseInsensitive) != nil
    else { return }
    let wasInactive = deviceInactive
    deviceInactive = true
    if wasInactive { return }
    print("🚫 This device is not active for this user - stopping tracking")
    DispatchQueue.main.async {
      self.safeSendEvent(withName: "onDeviceInactive", body: [:])
      self.stopLocationTracking()
    }
  }

  private func safeSendEvent(withName name: String, body: Any!) {
    if hasListeners {
      sendEvent(withName: name, body: body)
    } else {
      print("⚠️ Skipping event \(name) - no listeners")
    }
  }

  // MARK: - Real-time Checking
  private func startRealTimeChecking() {
    stopRealTimeChecking()
    
    realTimeTimer = Timer.scheduledTimer(
      timeInterval: REAL_TIME_CHECK_INTERVAL,
      target: self,
      selector: #selector(performRealTimeCheck),
      userInfo: nil,
      repeats: true
    )
    
    RunLoop.current.add(realTimeTimer!, forMode: .common)
    print("⏱️ Real-time checking started - will check every \(REAL_TIME_CHECK_INTERVAL) seconds")
    
    performRealTimeCheck()
  }
  
  private func stopRealTimeChecking() {
    realTimeTimer?.invalidate()
    realTimeTimer = nil
  }
  
  @objc private func performRealTimeCheck() {
    let currentTime = Date().timeIntervalSince1970

    print("""
    \n🔄 ===== REAL-TIME CHECK =====
    📱 Time: \(Date())
    🏛️ Current State: \(previousStateName)
    📡 Network: \(isConnected ? "Connected" : "Disconnected")
    ====================================
    """)

    if let location = lastKnownLocation {
      checkAndSendHoursAPI(location: location)
    }

    lastRealTimeCheck = currentTime
  }

  // MARK: - Missing Day Tracking Setup
  private func initializeMissingDayTracking() {
    NotificationCenter.default.addObserver(
      self,
      selector: #selector(handleAppDidBecomeActive),
      name: UIApplication.didBecomeActiveNotification,
      object: nil
    )
    
    NotificationCenter.default.addObserver(
      self,
      selector: #selector(handleAppDidEnterBackground),
      name: UIApplication.didEnterBackgroundNotification,
      object: nil
    )
    
    scheduleMidnightMissingDay()
  }
  
  @objc private func handleMissingDayBackgroundNotification() {
    print("📱 Received missing day background notification from AppDelegate")
    createTodaysMissingDay()
  }

  @objc private func handleAppDidBecomeActive() {
    print("📱 App became active")
    startRealTimeChecking()
  }
  
  @objc private func handleAppDidEnterBackground() {
    print("📱 App entered background")
  }

  // MARK: - Network Monitoring Setup
  private func setupNetworkMonitoring() {
    monitor.pathUpdateHandler = { [weak self] path in
      let wasConnected = self?.isConnected ?? false
      self?.isConnected = path.status == .satisfied

      print("📡 Network status: \(path.status == .satisfied ? "Connected" : "Disconnected")")

      if !wasConnected && path.status == .satisfied {
        print("📡 Internet connected - flushing offline queue")
        DispatchQueue.main.async {
          self?.flushOfflineQueue()
        }
      }
    }
    monitor.start(queue: monitorQueue)
  }

  // MARK: - Location Manager Setup
  private func setupLocationManager() {
    locationManager = CLLocationManager()
    locationManager.delegate = self
    // kCLLocationAccuracyHundredMeters + 100 m distanceFilter is the Apple-review-safe
    // configuration for state-level tracking:
    //   • draws ~10× less battery than kCLLocationAccuracyBest
    //   • 100 m is far below the smallest state width; zero impact on detection
    //   • pairs with startMonitoringSignificantLocationChanges (primary wake-up).
    locationManager.desiredAccuracy = kCLLocationAccuracyHundredMeters
    locationManager.distanceFilter = 100
    locationManager.activityType = .other
    locationManager.allowsBackgroundLocationUpdates = true
    locationManager.pausesLocationUpdatesAutomatically = false
    locationManager.startMonitoringSignificantLocationChanges()

    if !CLLocationManager.locationServicesEnabled() {
      print("⚠️ Location services are disabled")
      safeSendEvent(withName: "onLocationError", body: ["error": "Location services are disabled"])
    }
  }

  // MARK: - State Persistence

  private func saveState() {
    DispatchQueue.main.async {
      self.defaults.set(self.lastState, forKey: self.LAST_STATE_KEY)
      self.defaults.set(self.lastApiTime, forKey: self.LAST_API_TIME_KEY)
      self.defaults.set(self.previousLat ?? 0.0, forKey: self.PREVIOUS_LAT_KEY)
      self.defaults.set(self.previousLng ?? 0.0, forKey: self.PREVIOUS_LNG_KEY)
      self.defaults.set(self.previousCity, forKey: self.PREVIOUS_CITY_KEY)
      self.defaults.set(self.previousStateName, forKey: self.PREVIOUS_STATE_KEY)
      self.defaults.set(self.previousEnterTime, forKey: self.PREVIOUS_ENTER_TIME_KEY)
      self.defaults.set(self.lastTripProcessedTime, forKey: self.LAST_TRIP_TIME_KEY)
      self.defaults.set(self.currentStateName, forKey: self.CURRENT_STATE_NAME_KEY)
      self.defaults.set(self.previousCountyFips, forKey: self.PREVIOUS_COUNTY_FIPS_KEY)
      self.defaults.set(self.previousCountyName, forKey: self.PREVIOUS_COUNTY_NAME_KEY)
      self.defaults.set(self.previousCountyEnterTime, forKey: self.PREVIOUS_COUNTY_ENTER_TIME_KEY)
      self.defaults.set(self.previousDetectedCity, forKey: self.PREVIOUS_DETECTED_CITY_KEY)
      self.defaults.set(self.previousCityEnterTime, forKey: self.PREVIOUS_CITY_ENTER_TIME_KEY)
      self.defaults.set(self.lastLocationPingTime, forKey: self.LAST_LOCATION_PING_TIME_KEY)
      self.defaults.set(self.lastSentState, forKey: self.LAST_SENT_STATE_KEY)

      let dateFormatter = DateFormatter()
      dateFormatter.dateFormat = "yyyy-MM-dd"
      self.defaults.set(dateFormatter.string(from: Date()), forKey: self.LAST_TRACKED_DATE_KEY)

      let activeUserId = self.defaults.string(forKey: self.ACTIVE_USER_ID_KEY) ?? ""
      if !self.previousStateName.isEmpty && !activeUserId.isEmpty {
        self.defaults.set(
          [
            "userId": activeUserId,
            "state": self.previousStateName,
            "city": self.previousDetectedCity.isEmpty ? self.previousCity : self.previousDetectedCity,
            "lat": self.previousLat ?? 0.0,
            "lng": self.previousLng ?? 0.0,
            "enterTime": self.previousCityEnterTime > 0 ? self.previousCityEnterTime : self.previousEnterTime,
            "countyFips": self.previousCountyFips,
            "countyName": self.previousCountyName,
            "countyEnterTime": self.previousCountyEnterTime,
          ],
          forKey: self.LAST_CONFIRMED_STATE_KEY)
      }
      self.defaults.synchronize()

      self.sharedDefaults?.set(self.lastState, forKey: self.LAST_STATE_KEY)
      self.sharedDefaults?.set(self.lastApiTime, forKey: self.LAST_API_TIME_KEY)
      self.sharedDefaults?.set(self.lastTripProcessedTime, forKey: self.LAST_TRIP_TIME_KEY)
      self.sharedDefaults?.synchronize()
      self.defaults.set(self.lastTripKey, forKey: self.LAST_TRIP_KEY)
      UserDefaults.standard.set(self.lastHoursApiTime,forKey: "lastHoursApiTime")
    }
    
  }

  private func loadPersistedState() {
    isInitialStateLoaded = defaults.bool(forKey: INITIAL_STATE_LOADED_KEY)

    if let sharedState = sharedDefaults?.string(forKey: LAST_STATE_KEY) {
      lastState = sharedState
    } else {
      lastState = defaults.string(forKey: LAST_STATE_KEY) ?? ""
    }

    if let sharedApiTime = sharedDefaults?.double(forKey: LAST_API_TIME_KEY) as? TimeInterval,
      sharedApiTime > 0
    {
      lastApiTime = sharedApiTime
    } else {
      lastApiTime = defaults.double(forKey: LAST_API_TIME_KEY)
    }

    if let sharedTripTime = sharedDefaults?.double(forKey: LAST_TRIP_TIME_KEY) as? TimeInterval {
      lastTripProcessedTime = sharedTripTime
    } else {
      lastTripProcessedTime = defaults.double(forKey: LAST_TRIP_TIME_KEY)
    }

    let savedLat = defaults.double(forKey: PREVIOUS_LAT_KEY)
    let savedLng = defaults.double(forKey: PREVIOUS_LNG_KEY)
    previousLat = savedLat != 0.0 ? savedLat : nil
    previousLng = savedLng != 0.0 ? savedLng : nil

    previousCity = defaults.string(forKey: PREVIOUS_CITY_KEY) ?? ""
    previousStateName = defaults.string(forKey: PREVIOUS_STATE_KEY) ?? ""
    previousEnterTime = defaults.double(forKey: PREVIOUS_ENTER_TIME_KEY)
    currentStateName = defaults.string(forKey: CURRENT_STATE_NAME_KEY) ?? previousStateName
    previousCountyFips = defaults.string(forKey: PREVIOUS_COUNTY_FIPS_KEY) ?? ""
    previousCountyName = defaults.string(forKey: PREVIOUS_COUNTY_NAME_KEY) ?? ""
    previousCountyEnterTime = defaults.double(forKey: PREVIOUS_COUNTY_ENTER_TIME_KEY)
    previousDetectedCity = defaults.string(forKey: PREVIOUS_DETECTED_CITY_KEY) ?? ""
    previousCityEnterTime = defaults.double(forKey: PREVIOUS_CITY_ENTER_TIME_KEY)
    lastLocationPingTime = defaults.double(forKey: LAST_LOCATION_PING_TIME_KEY)
    lastSentState = defaults.string(forKey: LAST_SENT_STATE_KEY) ?? ""

    print("📦 Loaded persisted state:")
    print("   Initial State Loaded: \(isInitialStateLoaded)")
    print("   Last State: \(lastState)")
    print("   Last API Time: \(lastApiTime)")
    print("   Last Trip Time: \(lastTripProcessedTime)")
    print("   Previous City: \(previousCity)")
    print("   Previous State: \(previousStateName)")
    print("   Previous County: \(previousCountyName) (\(previousCountyFips))")
    print("   Previous Boundary City: \(previousDetectedCity)")
    lastTripKey = defaults.string(forKey: LAST_TRIP_KEY) ?? ""
    lastHoursApiTime = UserDefaults.standard.double(forKey: "lastHoursApiTime")
    print("🕓 Loaded Hours API Time:\(lastHoursApiTime)")
    }

  override static func requiresMainQueueSetup() -> Bool {
    return true
  }

  // MARK: - React Native Methods

  @objc
  func setConfig(_ config: [String: Any]) {
    print("📍 setConfig called with: \(config)")
    self.config = config

    // The offline queue and persisted state are device-wide. If a different account
    // (or an unknown owner) logs in, drop them so old events are never posted with
    // the new user's token.
    if let userId = config["userId"] as? String, !userId.isEmpty {
      let storedUserId = defaults.string(forKey: ACTIVE_USER_ID_KEY) ?? ""
      if storedUserId != userId {
        print("📍 Active user changed (\(storedUserId) → \(userId)) — resetting tracking data")
        resetUserTrackingData()
        defaults.set(userId, forKey: ACTIVE_USER_ID_KEY)
        defaults.synchronize()
      }
    }

    if let mode = config["geofencingMode"] as? String {
      self.geofencingMode = mode
    }
    if let country = config["geofencingCountry"] as? String {
      if country != self.geofencingCountry {
        self.geoJsonFeatures = nil
        self.countyFeatureCache.removeAll()
        self.cityFeatureCache.removeAll()
      }
      self.geofencingCountry = country
    }
    if let cityChange = config["cityChangeEventsEnabled"] as? Bool {
      self.cityChangeEventsEnabled = cityChange
    }
    if let inactive = config["deviceInactive"] as? Bool {
      self.deviceInactive = inactive
    }

    print("📍 Config updated — mode: \(geofencingMode), country: \(geofencingCountry), cityChange: \(cityChangeEventsEnabled)")

    var persisted: [String: Any] = [:]
    for key in [
      "domigoToken", "apiUrl", "deviceId", "userId", "googleApiKey",
      "geofencingMode", "geofencingCountry", "cityChangeEventsEnabled",
    ] {
      if let value = config[key], !(value is NSNull) { persisted[key] = value }
    }
    defaults.set(persisted, forKey: SAVED_CONFIG_KEY)
    defaults.synchronize()

    // Config aane se pehle roki hui location ab process karo
    locationQueue.async { [weak self] in
      guard let self = self, self.hasAuthToken(), let held = self.unconfiguredPendingLocation else { return }
      self.unconfiguredPendingLocation = nil
      self.addToPendingLocations(held)
    }

    DispatchQueue.main.async {
      self.fetchLastStateFromAPI()
    }
  }

  private func restoreSavedConfig() {
    guard let saved = defaults.dictionary(forKey: SAVED_CONFIG_KEY), !saved.isEmpty else { return }
    config = saved
    geofencingMode = saved["geofencingMode"] as? String ?? ""
    geofencingCountry = saved["geofencingCountry"] as? String ?? ""
    cityChangeEventsEnabled = saved["cityChangeEventsEnabled"] as? Bool ?? false
    print("📍 Restored saved config — mode: \(geofencingMode)")
  }

  private func hasAuthToken() -> Bool {
    return !((config["domigoToken"] as? String) ?? "").isEmpty
  }

  // Background me app suspend ho jaye to bhi chal rahi trip API / state transition poori ho
  // sake, iske liye iOS se extra time maango. Lautaya gaya closure kaam khatam hone par call karo.
  private func beginBackgroundTime(_ name: String) -> () -> Void {
    let lock = NSLock()
    var taskId = UIBackgroundTaskIdentifier.invalid
    var ended = false
    let end: () -> Void = {
      lock.lock()
      defer { lock.unlock() }
      if ended { return }
      ended = true
      if taskId != .invalid {
        UIApplication.shared.endBackgroundTask(taskId)
        taskId = .invalid
      }
    }
    lock.lock()
    taskId = UIApplication.shared.beginBackgroundTask(withName: name) { end() }
    lock.unlock()
    return end
  }

  // v1 APIs (locations/v1, locations/hours/v1, trip-days/v1) ke liye active device header
  private func applyDeviceIdHeader(_ request: inout URLRequest) {
    if let deviceId = config["deviceId"] as? String, !deviceId.isEmpty {
      request.setValue(deviceId, forHTTPHeaderField: "deviceId")
    }
  }

  // Settings > Notifications ka "Location" toggle (JS se)
  @objc
  func setLocationAlertsEnabled(_ enabled: Bool) {
    LocationAlerts.shared.setEnabled(enabled)
  }

  // Bheji gayi location alerts (JSON array string); JS inhe Notifications list me daalta hai
  @objc
  func consumeLocationAlertLog(
    _ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    let log = LocationAlerts.shared.consumeInboxLog()
    if let data = try? JSONSerialization.data(withJSONObject: log),
      let json = String(data: data, encoding: .utf8)
    {
      resolve(json)
    } else {
      resolve("[]")
    }
  }

  @objc
  func startLocationTracking() {
    print("📍 startLocationTracking called")
    defaults.set(true, forKey: TRACKING_ACTIVE_KEY)
    // User ne tracking chahi hai: location alerts (disabled / not always / missing / spoofing) chalu
    LocationAlerts.shared.setTrackingActive(true)
    DispatchQueue.main.async {
      self.requestLocationPermission()
    }
  }

  @objc
  func stopLocationTracking() {
    print("📍 stopLocationTracking called")
    defaults.set(false, forKey: TRACKING_ACTIVE_KEY)
    LocationAlerts.shared.setTrackingActive(false)
    DispatchQueue.main.async {
      self.locationManager.stopUpdatingLocation()
      self.isTracking = false
      self.safeSendEvent(withName: "onLocationStatus", body: ["status": "stopped"])
    }
  }

  // Called from JS on logout / account deletion.
  @objc
  func clearUserData() {
    print("🧹 clearUserData called")
    LocationAlerts.shared.setTrackingActive(false)
    resetUserTrackingData()
    config.removeValue(forKey: "domigoToken")
    defaults.removeObject(forKey: SAVED_CONFIG_KEY)
    defaults.set(false, forKey: TRACKING_ACTIVE_KEY)
    unconfiguredPendingLocation = nil
    defaults.removeObject(forKey: ACTIVE_USER_ID_KEY)
    defaults.synchronize()
  }

  // "Use this device" par JS call karta hai. Is phone ka saved state purana hai (beech me doosre
  // phone ne trips bana di hongi), use rakha to wahi trip dobara banti. Isliye state + backup
  // saaf karo, taaki agli location sirf seed ho. Offline queue (is phone ki apni entries) rehti hai.
  @objc
  func resetForDeviceSwitch() {
    print("📱 resetForDeviceSwitch called")
    let queue = defaults.array(forKey: OFFLINE_QUEUE_KEY)
    resetUserTrackingData()
    if let queue = queue {
      defaults.set(queue, forKey: OFFLINE_QUEUE_KEY)
    }
    defaults.removeObject(forKey: LAST_CONFIRMED_STATE_KEY)
    defaults.synchronize()
  }

  private func resetUserTrackingData() {
    let keys = [
      OFFLINE_QUEUE_KEY, LAST_STATE_KEY, LAST_API_TIME_KEY, PREVIOUS_LAT_KEY, PREVIOUS_LNG_KEY,
      PREVIOUS_CITY_KEY, PREVIOUS_STATE_KEY, PREVIOUS_ENTER_TIME_KEY, LAST_TRIP_TIME_KEY,
      INITIAL_STATE_LOADED_KEY, CURRENT_STATE_NAME_KEY, PREVIOUS_COUNTY_FIPS_KEY,
      PREVIOUS_COUNTY_NAME_KEY, PREVIOUS_COUNTY_ENTER_TIME_KEY, PREVIOUS_DETECTED_CITY_KEY,
      PREVIOUS_CITY_ENTER_TIME_KEY, LAST_LOCATION_PING_TIME_KEY, LAST_SENT_STATE_KEY,
      LAST_TRACKED_DATE_KEY, LAST_TRIP_KEY, "lastHoursApiTime",
    ]
    for key in keys {
      defaults.removeObject(forKey: key)
      sharedDefaults?.removeObject(forKey: key)
    }
    defaults.synchronize()
    sharedDefaults?.synchronize()

    lastState = ""
    lastApiTime = 0
    lastHoursApiTime = 0
    previousLat = nil
    previousLng = nil
    previousCity = ""
    previousStateName = ""
    previousEnterTime = 0
    lastTripKey = ""
    previousCountyFips = ""
    previousCountyName = ""
    previousCountyEnterTime = 0
    previousDetectedCity = ""
    previousCityEnterTime = 0
    currentStateName = ""
    lastLocationPingTime = 0
    lastSentState = ""
    lastCityChangeKey = ""
    countyChangeDetectedTime = 0
    isTransitionInProgress = false
    stateChangeDetectedTime = 0
    lastTripProcessedTime = 0
    isInitialStateLoaded = false
    isProcessingTrip = false
  }

  @objc
  func isTracking(_ resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    resolve(isTracking)
  }

  @objc
  func forceProcessPendingLocations() {
    print("🔧 Manually processing pending locations")
    checkForPendingBackgroundLocations()
  }

  @objc
  func resetInitialStateFlag() {
    print("🔄 Resetting initial state flag")
    isInitialStateLoaded = false
    defaults.set(false, forKey: INITIAL_STATE_LOADED_KEY)
    defaults.synchronize()
  }

  // MARK: - Background Location Processing

  private func checkForPendingBackgroundLocations() {
    if isInitialStateLoaded {
      print("📍 Initial state already loaded, skipping duplicate pending location check")
      return
    }

    locationQueue.async { [weak self] in
      guard let self = self else { return }

      if let sharedData = self.sharedDefaults?.dictionary(forKey: self.BACKGROUND_LOCATION_KEY)
        as? [String: Any]
      {
        print("📍 Found pending location in shared defaults")
        self.processLocationFromBackgroundData(sharedData)
        self.sharedDefaults?.removeObject(forKey: self.BACKGROUND_LOCATION_KEY)
        self.sharedDefaults?.synchronize()
      }

      if let standardData = self.defaults.dictionary(forKey: self.BACKGROUND_LOCATION_KEY)
        as? [String: Any]
      {
        print("📍 Found pending location in standard defaults")
        self.processLocationFromBackgroundData(standardData)
        self.defaults.removeObject(forKey: self.BACKGROUND_LOCATION_KEY)
        self.defaults.synchronize()
      }

      self.isInitialStateLoaded = true
      self.defaults.set(true, forKey: self.INITIAL_STATE_LOADED_KEY)
      self.defaults.synchronize()
    }
  }

  private func processLocationFromBackgroundData(_ data: [String: Any]) {
    guard let lat = data["latitude"] as? Double,
      let lng = data["longitude"] as? Double
    else {
      return
    }

    let accuracy = data["accuracy"] as? Double ?? 100.0

    print("📍 Processing pending background location: \(lat), \(lng), accuracy: \(accuracy)")

    if accuracy < 200 {
      let location = CLLocation(latitude: lat, longitude: lng)
      self.addToPendingLocations(location)
    }
  }

  private func addToPendingLocations(_ location: CLLocation) {
    locationQueue.async { [weak self] in
      guard let self = self else { return }

      self.pendingLocations.append(location)

      if self.pendingLocations.count > 10 {
        self.pendingLocations.removeFirst()
      }

      if !self.isProcessingPending {
        self.processNextPendingLocation()
      }
    }
  }

  private func processNextPendingLocation() {
    locationQueue.async { [weak self] in
      guard let self = self, !self.pendingLocations.isEmpty else {
        self?.isProcessingPending = false
        return
      }

      self.isProcessingPending = true

      guard let location = self.pendingLocations.last else {
        self.isProcessingPending = false
        return
      }

      self.pendingLocations.removeAll()

      self.processLocationInBackground(
        lat: location.coordinate.latitude, lng: location.coordinate.longitude)

      DispatchQueue.main.asyncAfter(deadline: .now() + 2.0) {
        self.isProcessingPending = false
        self.processNextPendingLocation()
      }
    }
  }

  private func isInternetAvailable() -> Bool {
    return isConnected
  }

  private func processLocationInBackground(lat: Double, lng: Double) {
//    flushOfflineQueue()

    // Token/mode abhi nahi (relaunch par JS ka setConfig baaki, ya user logged out): location ko
    // purane Google path se process mat karo. Pehle yahi path state ko chupchap "naya state" bana
    // deta tha aur token na hone se trip API skip ho jaati thi → state trip miss.
    if !hasAuthToken() || geofencingMode.isEmpty {
      print("⏸️ Config not ready — holding location until setConfig")
      unconfiguredPendingLocation = CLLocation(latitude: lat, longitude: lng)
      return
    }

    if geofencingMode == "local_native" {
      processWithLocalGeoJSON(lat: lat, lng: lng)
      return
    }

    if geofencingMode == "local_js" {
      print("local_js mode — skipping native geocoding")
      return
    }

    let currentTime = Date().timeIntervalSince1970
    lastGeocodeTime = currentTime
    backgroundProcessing = true

    let location = CLLocation(latitude: lat, longitude: lng)
    let backgroundGeocoder = CLGeocoder()

    let geocodeTimeout = 8.0
    var geocodeCompleted = false

    DispatchQueue.main.asyncAfter(deadline: .now() + geocodeTimeout) {
      if !geocodeCompleted {
        backgroundGeocoder.cancelGeocode()
        print("⏰ Geocoding timeout for background location")
        self.backgroundProcessing = false

        self.checkAndSendToAPI(
          lat: lat,
          lng: lng,
          city: "",
          state: "",
          address: "",
          isBackground: true,
          geocodeFailed: true
        )
      }
    }

    backgroundGeocoder.reverseGeocodeLocation(location) { [weak self] placemarks, error in
      geocodeCompleted = true
      guard let self = self else { return }

      self.backgroundProcessing = false

      if let error = error {
        print("❌ Background geocoding failed: \(error.localizedDescription)")

        self.checkAndSendToAPI(
          lat: lat,
          lng: lng,
          city: "",
          state: "",
          address: "",
          isBackground: true,
          geocodeFailed: true
        )
        return
      }

      guard let placemark = placemarks?.first else {
        print("❌ No placemark found for background location")
        self.checkAndSendToAPI(
          lat: lat,
          lng: lng,
          city: "",
          state: "",
          address: "",
          isBackground: true,
          geocodeFailed: true
        )
        return
      }

      let city = placemark.locality ?? placemark.subAdministrativeArea ?? ""
      let state = placemark.administrativeArea ?? ""
      let fullAddress = self.formatAddress(from: placemark)

      print("📍 Background location resolved: \(city), \(state)")

      self.loadPersistedState()

      self.checkAndSendToAPI(
        lat: lat,
        lng: lng,
        city: city,
        state: state,
        address: fullAddress,
        isBackground: true
      )
    }
  }

  private func formatDate1(_ timestamp: TimeInterval) -> String {
    let date = Date(timeIntervalSince1970: timestamp / 1000)
    let formatter = DateFormatter()
    formatter.dateFormat = "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'"
    formatter.timeZone = TimeZone(secondsFromGMT: 0)
    return formatter.string(from: date)
  }

  // MARK: - Location Permission and Updates

  private func requestLocationPermission() {
    let status = locationManager.authorizationStatus

    switch status {
    case .notDetermined:
      locationManager.requestAlwaysAuthorization()
    case .authorizedAlways, .authorizedWhenInUse:
      startLocationUpdates()
    case .denied, .restricted:
      safeSendEvent(withName: "onLocationError", body: ["error": "Location permission denied"])
    @unknown default:
      locationManager.requestAlwaysAuthorization()
    }
  }

  private func startLocationUpdates() {
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) {
      self.locationManager.startUpdatingLocation()
      self.isTracking = true
      self.safeSendEvent(withName: "onLocationStatus", body: ["status": "started"])
      print("🚀 Location tracking started")
    }
  }

  // MARK: - CLLocationManagerDelegate

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    guard let location = locations.last else { return }

    // Spoofing alert + aaj location aayi (missing location notification aage khiskao)
    LocationAlerts.shared.onLocation(location)

//processWithLocalGeoJSON(lat: location.coordinate.latitude, lng: location.coordinate.longitude)
//    let locationData: [String: Any] = [
//      "latitude": location.coordinate.latitude,
//      "longitude": location.coordinate.longitude,
//      "accuracy": location.horizontalAccuracy,
//      "speed": location.speed,
//      "altitude": location.altitude,
//      "timestamp": Date().timeIntervalSince1970 * 1000,
//      "provider": "ios",
//      "isBackground": backgroundProcessing,
//    ]

//    print(
//      "📍 Location update: \(location.coordinate.latitude), \(location.coordinate.longitude), accuracy: \(location.horizontalAccuracy)"
//    )
//    safeSendEvent(withName: "onLocationChanged", body: locationData)
    print("""
        📍 didUpdateLocations CALLED
        lat: \(location.coordinate.latitude)
        lng: \(location.coordinate.longitude)
        accuracy: \(location.horizontalAccuracy)
        """)

    if location.horizontalAccuracy < 100 {
      processLocation(location)
    } else {
      print("⚠️ Location accuracy too poor: \(location.horizontalAccuracy)")
    }
  }

  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    print("❌ Location error: \(error.localizedDescription)")
    safeSendEvent(withName: "onLocationError", body: ["error": error.localizedDescription])
    LocationAlerts.shared.onLocationError(error)
  }

  func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    let status = manager.authorizationStatus
    print("ℹ️ Authorization status changed: \(status.rawValue)")
    // Denied -> "Forget Something?", While Using -> "not set to always"
    LocationAlerts.shared.onAuthorizationChanged(status)

    switch status {
    case .authorizedAlways, .authorizedWhenInUse:
      if !isTracking {
        startLocationUpdates()
      }
    case .denied, .restricted:
      safeSendEvent(withName: "onLocationError", body: ["error": "Location permission denied"])
    default:
      break
    }
  }

  // MARK: - Location Processing Logic

  // private func processLocation(_ location: CLLocation) {
  //   addToPendingLocations(location)
  // }
  private func processLocation(
    _ location: CLLocation
  ) {
      lastKnownLocation = location
      addToPendingLocations(location)

      // Separate Hours API flow
      checkAndSendHoursAPI(
          location: location
      )
  }

  private func reverseGeocode(_ location: CLLocation) {
    if isGeocoding {
      return
    }

    if geocoder.isGeocoding {
      geocoder.cancelGeocode()
    }

    isGeocoding = true

    geocoder.reverseGeocodeLocation(location) { [weak self] placemarks, error in
      guard let self = self else { return }
      self.isGeocoding = false

      if let error = error {
        print("❌ Reverse geocoding failed:", error.localizedDescription)
        return
      }

      guard let placemark = placemarks?.first else { return }

      let city = placemark.locality ?? placemark.subAdministrativeArea ?? ""
      let state = placemark.administrativeArea ?? ""
      let fullAddress = self.formatAddress(from: placemark)

      self.safeSendEvent(
        withName: "onAddressResolved",
        body: [
          "latitude": location.coordinate.latitude,
          "longitude": location.coordinate.longitude,
          "city": city,
          "state": state,
          "fullAddress": fullAddress,
          "timestamp": Date().timeIntervalSince1970 * 1000,
          "isBackground": self.backgroundProcessing,
        ])

        print("❌ Reverse geocoding result:", city,state,fullAddress)


      self.checkAndSendToAPI(
        lat: location.coordinate.latitude,
        lng: location.coordinate.longitude,
        city: city,
        state: state,
        address: fullAddress,
        isBackground: self.backgroundProcessing
      )
    }
  }

  private func checkAndSendHoursAPI(
      location: CLLocation
  ) {
    print("""
    ⏳ Hours API skipped
    diff:  sec
    """)


      let now = Date().timeIntervalSince1970

      let timeDiff =
          now - lastHoursApiTime

      if timeDiff < HOURS_API_INTERVAL {

          print("""
          ⏳ Hours API skipped
          diff: \(Int(timeDiff)) sec
          """)

          return
      }

      print("""
      🕓 Hours API triggered
      diff: \(Int(timeDiff)) sec
      """)

      lastHoursApiTime = now

      saveState()

      reverseGeocodeForHoursAPI(
          location: location
      )
  }

  private func reverseGeocodeForHoursAPI(
    location: CLLocation
  ) {
    let hoursGeocoder = CLGeocoder()

      hoursGeocoder.reverseGeocodeLocation(          location
      ) { [weak self] placemarks, error in

          guard let self = self else {
              return
          }

          if let error = error {

              print("""
              ❌ Hours reverse geocode failed:
              \(error.localizedDescription)
              """)

              return
          }

          guard let placemark =
              placemarks?.first else {

              print("❌ No placemark found")
              return
          }

          let city =
              placemark.locality ?? ""

          let county = 
              placemark.subAdministrativeArea ?? ""

          let state =
              placemark.administrativeArea ?? ""

          let address =
              [
                  placemark.name,
                  placemark.locality,
                  placemark.administrativeArea,
                  placemark.country
              ]
              .compactMap { $0 }
              .joined(separator: ", ")

          self.sendHoursLocationAPI(
              latitude: location.coordinate.latitude,
              longitude: location.coordinate.longitude,
              city: city,
              county: county,
              state: state,
              address: address
          )
      }
  }
  private func sendHoursLocationAPI(
      latitude: Double,
      longitude: Double,
      city: String,
      county: String,
      state: String,
      address: String
  ) {

    if deviceInactive { return }

    guard let token = config["domigoToken"] as? String else {

        print("❌ No token for Hours API")
        return
    }

      guard let url = URL(
          string:
          // "https://stage.mydomigo.com/api/locations/hours"
          "https://stage.mydomigo.com/api/locations/hours/v1"
      ) else {
          return
      }

      let body: [String: Any] = [

          "latitude": latitude,
          "longitude": longitude,
          "city": city,
          "county": county,
          "state": state,
          "address": address
      ]

      var request = URLRequest(url: url)

      request.httpMethod = "POST"

      request.setValue(
          "application/json",
          forHTTPHeaderField: "Content-Type"
      )

      request.setValue(
          "Bearer \(token)",
          forHTTPHeaderField: "Authorization"
      )

      applyDeviceIdHeader(&request)

      request.httpBody =
          try? JSONSerialization.data(
              withJSONObject: body
          )

      URLSession.shared.dataTask(
          with: request
      ) { data, response, error in

          self.checkInactiveDevice(data)

          if let error = error {

              print("""
              ❌ Hours API failed:
              \(error.localizedDescription)
              """)

              return
          }

          if let httpResponse =
              response as? HTTPURLResponse {

              print("""
              🕓 Hours API status:
              \(httpResponse.statusCode)
              """)

              if httpResponse.statusCode == 200 {

                  print("""
                  ✅ Hours API success

                  City: \(city)
                  County: \(county)
                  State: \(state)
                  Address: \(address)
                  """)
              }
          }

      }.resume()
  }

  private func formatAddress(from placemark: CLPlacemark) -> String {
    var addressComponents: [String] = []

    if let subThoroughfare = placemark.subThoroughfare {
      addressComponents.append(subThoroughfare)
    }
    if let thoroughfare = placemark.thoroughfare {
      addressComponents.append(thoroughfare)
    }
    if let locality = placemark.locality {
      addressComponents.append(locality)
    }
    if let administrativeArea = placemark.administrativeArea {
      addressComponents.append(administrativeArea)
    }
    if let postalCode = placemark.postalCode {
      addressComponents.append(postalCode)
    }
    if let country = placemark.country {
      addressComponents.append(country)
    }

    return addressComponents.joined(separator: ", ")
  }

  private func fetchLastStateFromAPI() {
    guard let domigoToken = config["domigoToken"] as? String else {
      print("❌ Domigo token not configured for last state fetch")
      return
    }

    let apiUrl = "https://stage.mydomigo.com/api/locations/current"

    guard let url = URL(string: apiUrl) else {
      print("❌ Invalid last state API URL")
      return
    }

    var request = URLRequest(url: url)
    request.httpMethod = "GET"
    request.setValue("application/json", forHTTPHeaderField: "accept")
    request.setValue("Bearer \(domigoToken)", forHTTPHeaderField: "Authorization")

    print("🔄 Fetching last state from API...")

    let task = URLSession.shared.dataTask(with: request) { [weak self] data, response, error in
      guard let self = self else { return }
      self.checkInactiveDevice(data)

      if let error = error {
        print("❌ Failed to fetch last state: \(error.localizedDescription)")
        return
      }

      guard let data = data else {
        print("❌ No data received for last state")
        return
      }

      do {
        if let json = try JSONSerialization.jsonObject(with: data, options: []) as? [String: Any] {
          if let success = json["success"] as? Bool, success == true {
            if let result = json["result"] as? [String: Any] {
              if let state = result["state"] as? String {
                self.lastState = state
                print("✅ Last state fetched from API: \(state)")

                if let recordedAt = result["recordedAt"] as? String {
                  let dateFormatter = ISO8601DateFormatter()
                  if let date = dateFormatter.date(from: recordedAt) {
                    self.lastApiTime = date.timeIntervalSince1970 * 1000
                    print("⏰ Last API time updated: \(recordedAt)")
                  }
                }

                self.saveState()
              }
            }
          }
        }
      } catch {
        print("❌ Error parsing last state response: \(error.localizedDescription)")
      }
    }

    task.resume()
  }

  private func normalizeState(_ state: String) -> String {
    let trimmed = state.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()

    let stateMap: [String: String] = [
        "AL": "ALABAMA",
        "AK": "ALASKA",
        "AZ": "ARIZONA",
        "AR": "ARKANSAS",
        "CA": "CALIFORNIA",
        "CO": "COLORADO",
        "CT": "CONNECTICUT",
        "DE": "DELAWARE",
        "FL": "FLORIDA",
        "GA": "GEORGIA",
        "HI": "HAWAII",
        "ID": "IDAHO",
        "IL": "ILLINOIS",
        "IN": "INDIANA",
        "IA": "IOWA",
        "KS": "KANSAS",
        "KY": "KENTUCKY",
        "LA": "LOUISIANA",
        "ME": "MAINE",
        "MD": "MARYLAND",
        "MA": "MASSACHUSETTS",
        "MI": "MICHIGAN",
        "MN": "MINNESOTA",
        "MS": "MISSISSIPPI",
        "MO": "MISSOURI",
        "MT": "MONTANA",
        "NE": "NEBRASKA",
        "NV": "NEVADA",
        "NH": "NEW HAMPSHIRE",
        "NJ": "NEW JERSEY",
        "NM": "NEW MEXICO",
        "NY": "NEW YORK",
        "NC": "NORTH CAROLINA",
        "ND": "NORTH DAKOTA",
        "OH": "OHIO",
        "OK": "OKLAHOMA",
        "OR": "OREGON",
        "PA": "PENNSYLVANIA",
        "RI": "RHODE ISLAND",
        "SC": "SOUTH CAROLINA",
        "SD": "SOUTH DAKOTA",
        "TN": "TENNESSEE",
        "TX": "TEXAS",
        "UT": "UTAH",
        "VT": "VERMONT",
        "VA": "VIRGINIA",
        "WA": "WASHINGTON",
        "WV": "WEST VIRGINIA",
        "WI": "WISCONSIN",
        "WY": "WYOMING",


        // Canada Provinces
        "ON": "ONTARIO",
        "QC": "QUEBEC",
        "BC": "BRITISH COLUMBIA",
        "AB": "ALBERTA",
        "MB": "MANITOBA",
        "SK": "SASKATCHEWAN",
        "NB": "NEW BRUNSWICK",
        "NS": "NOVA SCOTIA",
        "PE": "PRINCE EDWARD ISLAND",
        "NL": "NEWFOUNDLAND AND LABRADOR",
        "YT": "YUKON",
        "NT": "NORTHWEST TERRITORIES",
        "NU": "NUNAVUT",
    ]

    if let fullName = stateMap[trimmed] {
        return fullName
    }

    return trimmed
  }


  private func stateComparisonKey(_ state: String) -> String {
      return normalizeState(state)
          .trimmingCharacters(in: .whitespacesAndNewlines)
          .lowercased()
  }

  private func displayStateName(_ state: String) -> String {
    let trimmed = state.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty else { return "" }

    return normalizeState(trimmed)
      .lowercased()
      .split(separator: " ")
      .map { $0.prefix(1).uppercased() + String($0.dropFirst()) }
      .joined(separator: " ")
  }

  private func checkAndSendToAPI(
    lat: Double, lng: Double, city: String, state: String, address: String,
    isBackground: Bool = false, geocodeFailed: Bool = false, skipTripCreation: Bool = false
  ) {
    
    let currentTimeMs = Date().timeIntervalSince1970 * 1000
    let currentTimeSeconds = Date().timeIntervalSince1970

    let lastApiTimeSeconds = lastApiTime / 1000
    let timeDifferenceSeconds = currentTimeSeconds - lastApiTimeSeconds

    // let normalizedCurrentState = normalizeState(state)
    // let normalizedLastState = normalizeState(lastState)
    let normalizedCurrentState = stateComparisonKey(state)
    let normalizedLastState = stateComparisonKey(lastState)

    // let stateChanged = !state.isEmpty && !lastState.isEmpty && state != lastState
    let stateChanged =
    !normalizedCurrentState.isEmpty &&
    !normalizedLastState.isEmpty &&
    normalizedCurrentState != normalizedLastState
    let timePassed = timeDifferenceSeconds >= FOUR_HOURS_IN_SECONDS

    print("⏰ Time difference: \(timeDifferenceSeconds / 60) minutes")
    print("🏛️ State changed: \(stateChanged) (last: '\(lastState)', current: '\(state)')")
    print("🕒 4 hours passed: \(timePassed)")

    if stateChanged || timePassed {
      print("✅ Conditions met - Sending to API")

      if previousEnterTime == 0 {
        previousLat = lat
        previousLng = lng
        previousCity = city
         // comparison key store karo
        previousStateName = normalizedCurrentState
        previousEnterTime = currentTimeMs
      }
     if let county = detectCountyFromGeoJSON(stateFips: state, lat: lat, lng: lng) {

    previousCountyFips = county.fips
    previousCountyName = county.name
    previousCountyEnterTime = Date().timeIntervalSince1970 * 1000

    print("📍 County seeded after state change: \(county.name)")
     }
      let tripKey = "\(previousStateName)-\(state)-\(Int(previousEnterTime))"

      if tripKey == lastTripKey {
          print("⚠️ Duplicate trip blocked with key: \(tripKey)")
          return
      }
      let tripCooldownPassed =
        currentTimeSeconds - (lastTripProcessedTime / 1000) >= TRIP_COOLDOWN_SECONDS
      
      let timeDiff = currentTimeSeconds - (lastTripProcessedTime / 1000)

      if timeDiff < 30 {
          print("⚠️ Skipping trip - too soon")
          return
      }

      if stateChanged && previousStateName != "" && !isProcessingTrip && !skipTripCreation {
        isProcessingTrip = true
        lastTripProcessedTime = currentTimeMs
        lastTripKey = tripKey

        let dateFormatter = DateFormatter()
        dateFormatter.dateFormat = "yyyy-MM-dd"
        let today = dateFormatter.string(from: Date())
        let tripStartTime =
        previousCityEnterTime > 0
        ? previousCityEnterTime
        : previousEnterTime

        sendTripFormData(
          kind: "trip",
          date: today,
          typeOfDayId: 1,
          isCommissionDay: false,
          isRemoteWork: false,
          remoteHours: 0,
          isTravelling: true,
          tripTypeId: 1,
          tripModeId: 1,
          confirmationNo: "",
          vendor: "",
          hasProof: false,
          proofType: "other",
          notes: "Auto-tracked trip",
          creationType: "automatic",
          remoteLocation: "",
          stateId: nil,
          isUpdated:false,
          originCity: previousCity,
          originCounty: nil,
          originState: previousStateName,
          originLat: previousLat,
          originLng: previousLng,
          destinationCity: city,
          destinationCounty: nil,
          destinationState: state,
          destinationLat: lat,
          destinationLng: lng,
          startDate: tripStartTime,
          endDate: currentTimeMs
        )
      }

      sendToDomigoAPI(
        lat: lat,
        lng: lng,
        city: city,
        state: state,
        address: address,
        isBackground: isBackground
      )

      lastState = normalizedCurrentState
      lastApiTime = currentTimeMs

      if !geocodeFailed {
        previousLat = lat
        previousLng = lng
        previousCity = city
        // previousStateName = state
        previousStateName = normalizedCurrentState
        previousEnterTime = currentTimeMs
      }

      saveState()

      if isProcessingTrip {
        DispatchQueue.main.asyncAfter(deadline: .now() + 5.0) {
          self.isProcessingTrip = false
        }
      }
    } else {
      print("⏳ No API update required (No state change & 4hr not passed)")
    }
  }

  private func sendToDomigoAPI(
    lat: Double, lng: Double, city: String, state: String, address: String,
    isBackground: Bool = false
  ) {
    if deviceInactive { return }
    guard let domigoToken = config["domigoToken"] as? String,
      let apiUrl = config["apiUrl"] as? String
    else {
      print("❌ Domigo token or API URL not configured")
      safeSendEvent(
        withName: "onLocationError", body: ["error": "Domigo token or API URL not configured"])
      return
    }

    let body: [String: Any] = [
      "latitude": lat,
      "longitude": lng,
      "state": state,
      "city": city,
      "address": address,
      "isBackground": isBackground,
    ]

    guard let url = URL(string: apiUrl) else {
      print("❌ Invalid API URL: \(apiUrl)")
      safeSendEvent(withName: "onLocationError", body: ["error": "Invalid API URL"])
      return
    }

    var request = URLRequest(url: url)
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.setValue("Bearer \(domigoToken)", forHTTPHeaderField: "Authorization")
    applyDeviceIdHeader(&request)

    do {
      request.httpBody = try JSONSerialization.data(withJSONObject: body, options: [])
    } catch {
      print("❌ Error creating request body: \(error)")
      safeSendEvent(
        withName: "onLocationError",
        body: ["error": "Error creating request body: \(error.localizedDescription)"])
      return
    }

    let task = URLSession.shared.dataTask(with: request) { [weak self] data, response, error in
      guard let self = self else { return }
      self.checkInactiveDevice(data)

      if let error = error {
        print("❌ API call failed: \(error.localizedDescription)")
        return
      }

      if let httpResponse = response as? HTTPURLResponse {
        if httpResponse.statusCode == 200 || httpResponse.statusCode == 201 {
          print("✅ Location sent to Domigo API successfully")

          self.safeSendEvent(
            withName: "onApiSuccess",
            body: [
              "message": "Location sent to API successfully",
              "state": state,
              "city": city,
              "timestamp": Date().timeIntervalSince1970 * 1000,
              "isBackground": isBackground,
            ])
        } else {
          let errorMessage = "API error \(httpResponse.statusCode)"
          print("❌ \(errorMessage)")
        }
      }
    }

    task.resume()
  }

  private func sendLocationPing(
    lat: Double,
    lng: Double,
    state: String,
    stateCode: String,
    countryCode: String
  ) {
    if deviceInactive { return }
    let currentTimeMs = Date().timeIntervalSince1970 * 1000
    let stateKey = stateComparisonKey(state)
    let lastSentKey = stateComparisonKey(lastSentState)
    let isTimeBased = currentTimeMs - lastLocationPingTime >= LOCATION_PING_INTERVAL_MS
    let isStateChanged = stateKey != lastSentKey

    if !isTimeBased && !isStateChanged {
      print("⏳ Location ping skipped (no 15min / no state change)")
      return
    }

    guard let domigoToken = config["domigoToken"] as? String,
      let apiUrl = config["apiUrl"] as? String,
      let url = URL(string: apiUrl)
    else {
      print("❌ Domigo token or API URL not configured for location ping")
      return
    }

    let body: [String: Any] = [
      "latitude": lat,
      "longitude": lng,
      "state": state,
      "city": state,
      "address": state,
      "stateCode": stateCode,
      "countryCode": countryCode,
    ]

    var request = URLRequest(url: url)
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.setValue("Bearer \(domigoToken)", forHTTPHeaderField: "Authorization")
    applyDeviceIdHeader(&request)

    do {
      request.httpBody = try JSONSerialization.data(withJSONObject: body, options: [])
    } catch {
      print("❌ Error creating location ping body: \(error.localizedDescription)")
      return
    }

    URLSession.shared.dataTask(with: request) { [weak self] data, response, error in
      guard let self = self else { return }
      self.checkInactiveDevice(data)

      if let error = error {
        print("❌ Location ping failed: \(error.localizedDescription)")
        return
      }

      let status = (response as? HTTPURLResponse)?.statusCode ?? 0
      guard status >= 200 && status < 300 else {
        print("❌ Location ping error: \(status)")
        return
      }

      print("✅ Location ping success")
      self.lastLocationPingTime = currentTimeMs
      self.lastSentState = state
      self.lastState = state
      self.lastApiTime = currentTimeMs
      self.currentStateName = state
      self.saveState()
      self.safeSendEvent(
        withName: "onApiSuccess",
        body: [
          "message": "Location sent to API successfully",
          "state": state,
          "city": state,
          "timestamp": currentTimeMs,
        ])
    }.resume()
  }

  // MARK: - SIMPLIFIED Missing Day Functions
  
  private func scheduleMidnightMissingDay() {
    scheduleNextMidnightCheck()
  }

  private func scheduleNextMidnightCheck() {
    let calendar = Calendar.current
    let now = Date()
    
    // Get today's 1:22 PM (ya jo bhi time chahiye)
    var components = calendar.dateComponents([.year, .month, .day], from: now)
    components.hour = 0
    components.minute = 5
    components.second = 0
    
    guard let scheduledTime = calendar.date(from: components) else {
        print("❌ Failed to create date")
        return
    }
    
    // Determine next run time
    let nextRunTime: Date
    if now < scheduledTime {
        nextRunTime = scheduledTime
        print("📅 Scheduling for TODAY at 12:05 AM")
    } else {
        nextRunTime = calendar.date(byAdding: .day, value: 1, to: scheduledTime)!
        print("📅 Scheduling for TOMORROW at 12:05 AM")
    }
    
    print("⏰ Next missing day check at: \(nextRunTime)")
    
    // Cancel previous timer
    midnightCheckTimer?.cancel()
    
    // Create new timer
    let timer = DispatchSource.makeTimerSource(queue: midnightCheckQueue)
    timer.schedule(wallDeadline: .now() + nextRunTime.timeIntervalSinceNow, repeating: .never)
    timer.setEventHandler { [weak self] in
        print("🕒 Running scheduled missing day check at \(Date())")
        DispatchQueue.main.async {
            // SIMPLE - bas missing day banao, koi check nahi
            self?.createTodaysMissingDay()
            self?.scheduleNextMidnightCheck()
        }
    }
    timer.resume()
    midnightCheckTimer = timer
  }

  // SIMPLE - Bas aaj ka missing day banao
  private func createTodaysMissingDay() {
    // Sirf tab jab user logged in hai aur is phone par tracking chal rahi hai. Logout / tracking
    // band / inactive phone par koi starting day nahi banta — user calendar se khud add karega.
    guard hasAuthToken(), defaults.bool(forKey: TRACKING_ACTIVE_KEY), !deviceInactive else {
      print("⏸️ Missing day skipped — not logged in / tracking off / inactive device")
      return
    }
    if defaults.string(forKey: LAST_MISSING_DAY_KEY) == missingDayMarker() {
      return
    }
    let today = getTodayString()
    let stateToUse = getStateForMissingDay()
    
    print("📝 Creating missing day for TODAY: \(today) in state: \(stateToUse)")
    
    if stateToUse.isEmpty {
      print("❌ Cannot create missing day - no state available")
      // Try to get state from somewhere
      if !previousStateName.isEmpty {
        createWithState(previousStateName)
      } else if !lastState.isEmpty {
        createWithState(lastState)
      }
      return
    }
    
    createWithState(stateToUse)
  }
  
  private func createWithState(_ state: String) {
    let today = getTodayString()
    
    if isInternetAvailable() {
      // Online mode - send immediately
      sendTripFormData(
        kind: "missing",
        date: today,
        typeOfDayId: 1,
        isCommissionDay: false,
        isRemoteWork: false,
        remoteHours: 0,
        isTravelling: false,
        tripTypeId: nil,
        tripModeId: nil,
        confirmationNo: "",
        vendor: "",
        hasProof: false,
        proofType: "other",
        notes: "Auto-tracked missing day",
        creationType: "automatic",
        remoteLocation: "",
        stateId: state,
        isUpdated:false,
        // originCity: previousCity,
        originCity: previousDetectedCity.isEmpty ? previousCity : previousDetectedCity,
        originCounty: previousCountyName,
        originState: nil,
        originLat: nil,
        originLng: nil,
        // destinationCity: previousCity,
        destinationCity: previousDetectedCity.isEmpty ? previousCity : previousDetectedCity,
        destinationCounty: previousCountyName,
        destinationState: nil,
        destinationLat: nil,
        destinationLng: nil
      )
    } else {
      // Offline mode - queue for later
      print("📱 Offline mode - queuing missing day for today")
      let payload: [String: Any] = [
        "kind": "missing",
        "date": today,
        "state": state,
        "originCity": previousDetectedCity.isEmpty ? previousCity : previousDetectedCity,
        "originCounty": previousCountyName,

        // "destinationCity": previousCity,
        "destinationCity": previousDetectedCity.isEmpty ? previousCity : previousDetectedCity,
        "destinationCounty": previousCountyName,

        "creationType": "automatic",
      ]
      enqueueToOfflineQueue(payload)
    }

    defaults.set(missingDayMarker(), forKey: LAST_MISSING_DAY_KEY)
    updateLastTrackedDate()
  }

  private func missingDayMarker() -> String {
    return "\(defaults.string(forKey: ACTIVE_USER_ID_KEY) ?? "")|\(getTodayString())"
  }

  private func getTodayString() -> String {
    let formatter = DateFormatter()
    formatter.dateFormat = "yyyy-MM-dd"
    formatter.timeZone = TimeZone.current
    return formatter.string(from: Date())
  }

  private func getStateForMissingDay() -> String {
    if !previousStateName.isEmpty {
      return previousStateName
    }
    if !lastState.isEmpty {
      return lastState
    }
    return ""
  }

  private func updateLastTrackedDate() {
    let today = getTodayString()
    defaults.set(today, forKey: LAST_TRACKED_DATE_KEY)
    sharedDefaults?.set(today, forKey: LAST_TRACKED_DATE_KEY)
    defaults.synchronize()
    sharedDefaults?.synchronize()
    print("📅 Last tracked date updated to: \(today)")
  }

  private func sendTripFormData(
    kind: String,
    date: String?,
    typeOfDayId: Int?,
    isCommissionDay: Bool,
    isRemoteWork: Bool,
    remoteHours: Int?,
    isTravelling: Bool,
    tripTypeId: Int?,
    tripModeId: Int?,
    confirmationNo: String?,
    vendor: String?,
    hasProof: Bool,
    proofType: String?,
    notes: String?,
    creationType: String?,
    remoteLocation: String?,
    stateId: String?,
    isUpdated:Bool,
    originCity: String?,
    originCounty: String?,
    originState: String?,
    originLat: Double?,
    originLng: Double?,

    destinationCity: String?,
    destinationCounty: String?,
    destinationState: String?,
    destinationLat: Double?,
    destinationLng: Double?,
    startDate: TimeInterval? = nil,
    endDate: TimeInterval? = nil
  ) {
    if deviceInactive {
      print("🚫 \(kind) NOT sent — this device is marked inactive (Use this device se active karo)")
      return
    }

    let queuePayload: [String: Any] = [
      "kind": kind,
      "date": date ?? "",
      "originCity": originCity ?? "",
      "originCounty": originCounty ?? "",
      "originState": originState ?? "",
      "originLat": originLat ?? 0,
      "originLng": originLng ?? 0,
      "destinationCity": destinationCity ?? "",
      "destinationCounty": destinationCounty ?? "",
      "destinationState": destinationState ?? "",
      "destinationLat": destinationLat ?? 0,
      "destinationLng": destinationLng ?? 0,
      "startDate": startDate ?? 0,
      "endDate": endDate ?? 0,
      "state": stateId ?? "",
      "creationType": creationType ?? "automatic"
    ]

    // Token abhi nahi hai to entry chhodo mat, queue me rakho (token aate hi flush hogi)
    guard let domigoToken = config["domigoToken"] as? String, !domigoToken.isEmpty else {
      print("❌ Domigo token not configured for trip API — queued")
      enqueueToOfflineQueue(queuePayload)
      return
    }

    let boundary = UUID().uuidString
    // guard let url = URL(string: "https://stage.mydomigo.com/api/trip-days") else {
    guard let url = URL(string: "https://stage.mydomigo.com/api/trip-days/v1") else {
      print("❌ Invalid trip API URL")
      return
    }

    var request = URLRequest(url: url)
    request.httpMethod = "POST"
    request.setValue("Bearer \(domigoToken)", forHTTPHeaderField: "Authorization")
    applyDeviceIdHeader(&request)
    request.setValue(
      "multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")

    var body = Data()

    func addField(_ name: String, _ value: String) {
      body.append("--\(boundary)\r\n".data(using: .utf8)!)
      body.append("Content-Disposition: form-data; name=\"\(name)\"\r\n\r\n".data(using: .utf8)!)
      body.append("\(value)\r\n".data(using: .utf8)!)
    }

    func addOptionalField(_ name: String, _ value: String?) {
      guard let value = value, !value.isEmpty else { return }
      addField(name, value)
    }

    func addOptionalIntField(_ name: String, _ value: Int?) {
      guard let value = value else { return }
      addField(name, String(value))
    }

    func addOptionalDoubleField(_ name: String, _ value: Double?) {
      guard let value = value else { return }
      addField(name, String(value))
    }

    func boolToString(_ value: Bool) -> String {
      return value ? "true" : "false"
    }

    addField("kind", kind)
    addOptionalField("date", date)
    addOptionalIntField("typeOfDayId", typeOfDayId ?? 1)
    addField("isCommissionDay", boolToString(isCommissionDay))
    addField("isRemoteWork", boolToString(isRemoteWork))
    addOptionalIntField("remoteHours", remoteHours)
    addField("isTravelling", boolToString(isTravelling))
    addOptionalIntField("tripTypeId", tripTypeId)
    addOptionalIntField("tripModeId", tripModeId)
    addOptionalField("confirmationNo", confirmationNo)
    addOptionalField("vendor", vendor)
    addField("hasProof", boolToString(hasProof))
    addField("proofType", proofType ?? "other")
    addOptionalField("notes", notes)
    addOptionalField("creationType", creationType)
    addOptionalField("remoteLocation", remoteLocation)
    addField("attachments", "[]")

    if kind == "missing" {
      addOptionalField("state", stateId)
      addOptionalField("originCity", originCity)
      addOptionalField("originCounty", originCounty)

      addOptionalField("destinationCity", destinationCity)
      addOptionalField("destinationCounty", destinationCounty)
    }

      if kind == "trip" || kind == "city_change" {

        addOptionalField("originCity", originCity)
        addOptionalField("originState", originState)
        addOptionalDoubleField("originLat", originLat)
        addOptionalDoubleField("originLng", originLng)

        addOptionalField("destinationCity", destinationCity)
        addOptionalField("destinationState", destinationState)
        addOptionalDoubleField("destinationLat", destinationLat)
        addOptionalDoubleField("destinationLng", destinationLng)

        if let start = startDate {
          addField("startDate", formatDate1(start))
        }

        if let end = endDate {
          addField("endDate", formatDate1(end))
        }
      }

      if kind == "county_change" {

        addOptionalField("originCounty", originCounty)
        addOptionalField("originState", originState)
        addOptionalDoubleField("originLat", originLat)
        addOptionalDoubleField("originLng", originLng)

        addOptionalField("destinationCounty", destinationCounty)
        addOptionalField("destinationState", destinationState)
        addOptionalDoubleField("destinationLat", destinationLat)
        addOptionalDoubleField("destinationLng", destinationLng)

        if let start = startDate {
          addField("startDate", formatDate1(start))
        }

        if let end = endDate {
          addField("endDate", formatDate1(end))
        }
      }

    if kind == "city_change" {
      let formattedStartDate: String
      if let startDate = startDate {
        formattedStartDate = formatDate1(startDate)
      } else {
        formattedStartDate = ""
      }

      let formattedEndDate: String
      if let endDate = endDate {
        formattedEndDate = formatDate1(endDate)
      } else {
        formattedEndDate = ""
      }

      var debugData: [String: Any] = [:]
      debugData["kind"] = kind
      debugData["date"] = date ?? ""
      debugData["originCity"] = originCity ?? ""
      debugData["originState"] = originState ?? ""
      debugData["destinationCity"] = destinationCity ?? ""
      debugData["destinationState"] = destinationState ?? ""
      debugData["originLat"] = originLat ?? 0.0
      debugData["originLng"] = originLng ?? 0.0
      debugData["destinationLat"] = destinationLat ?? 0.0
      debugData["destinationLng"] = destinationLng ?? 0.0
      debugData["startDate"] = formattedStartDate
      debugData["endDate"] = formattedEndDate

      safeSendEvent(withName: "onCityChangeDebug", body: debugData)
    }

    body.append("--\(boundary)--\r\n".data(using: .utf8)!)
    request.httpBody = body

    let endBackgroundTime = beginBackgroundTime("DomigoTripAPI")
    let task = URLSession.shared.dataTask(with: request) { [weak self] data, response, error in
      defer { endBackgroundTime() }
      guard let self = self else { return }
      self.checkInactiveDevice(data)

      if let error = error {
        print("❌ Trip API error: \(error.localizedDescription)")
        self.enqueueToOfflineQueue(queuePayload)
        return
      }

      let status = (response as? HTTPURLResponse)?.statusCode ?? 0

      let responseText = data.flatMap { String(data: $0, encoding: .utf8) } ?? ""
      // Server 2xx ke saath bhi {"success": false, "message": ...} bhej sakta hai (trip nahi bani)
      let rejected =
        (data.flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Any])?["success"]
        as? Bool == false

      if status < 200 || status >= 300 {
        print("❌ Trip API failed with status: \(status) body: \(responseText)")
        // Inactive phone ka data queue me nahi rakhna
        if !self.deviceInactive { self.enqueueToOfflineQueue(queuePayload) }
      } else if rejected {
        print("❌ Trip API returned success:false for \(kind) — status: \(status) body: \(responseText)")
      } else {
        print("✅ Trip API successful for \(kind) on date: \(date ?? "") body: \(responseText)")
        self.safeSendEvent(
          withName: "onTripApiResponse",
          body: [
            "success": true,
            "kind": kind,
            "date": date ?? "",
            "timestamp": Date().timeIntervalSince1970 * 1000,
          ])
      }
    }

    task.resume()
  }

  // MARK: - Offline Queue

  private func enqueueToOfflineQueue(_ payload: [String: Any]) {
    // No logged-in user → nobody owns this event; don't keep it for the next account.
    // The persisted owner id survives app relaunch (config is only set once JS starts tracking).
    let hasOwner = !(defaults.string(forKey: ACTIVE_USER_ID_KEY) ?? "").isEmpty
    let hasToken = !((config["domigoToken"] as? String) ?? "").isEmpty
    guard hasOwner || hasToken else {
      print("📦 Offline queue: no active user, event not queued")
      return
    }
    var queue = defaults.array(forKey: OFFLINE_QUEUE_KEY) as? [[String: Any]] ?? []
    let entry: [String: Any] = [
      "payload": payload,
      "retryCount": 0,
      "timestamp": Date().timeIntervalSince1970 * 1000,
    ]
    queue.append(entry)
    defaults.set(queue, forKey: OFFLINE_QUEUE_KEY)
    defaults.synchronize()
    print("📦 Offline queue: enqueued event, queue size=\(queue.count)")
  }

  // Network "connected" hone ke turant baad (jaise airplane mode hatate hi) request fail ho
  // sakti hai. Pehle queue sirf disconnected -> connected par flush hoti thi, isliye wo trip
  // agle network change tak padi rehti thi. Ab har location par (max har 60s) retry.
  private var lastQueueFlushAttempt: TimeInterval = 0
  private var isFlushingQueue = false

  private func flushOfflineQueueIfDue() {
    let now = Date().timeIntervalSince1970
    guard isInternetAvailable(), now - lastQueueFlushAttempt >= 60 else { return }
    lastQueueFlushAttempt = now
    DispatchQueue.main.async {
      self.flushOfflineQueue()
    }
  }

  private func flushOfflineQueue() {
    if deviceInactive { return }
    if isFlushingQueue { return }
    guard let queue = defaults.array(forKey: OFFLINE_QUEUE_KEY) as? [[String: Any]], !queue.isEmpty
    else { return }
    guard let domigoToken = config["domigoToken"] as? String, !domigoToken.isEmpty else { return }
    isFlushingQueue = true
    let flushedTimestamps = Set(queue.compactMap { $0["timestamp"] as? Double })

    print("📦 Offline queue: flushing \(queue.count) events")
    var remaining: [[String: Any]] = []

    let group = DispatchGroup()
    for var entry in queue {
      let retryCount = entry["retryCount"] as? Int ?? 0
      if retryCount >= MAX_OFFLINE_RETRIES {
        print("📦 Offline queue: dropping event after \(MAX_OFFLINE_RETRIES) retries")
        continue
      }
      guard let payload = entry["payload"] as? [String: Any] else { continue }

      group.enter()
      sendQueuedEntry(payload, token: domigoToken) { success, networkError in
        if !success {
          // Inactive ya network error par retry count mat badhao, entry waise hi rakho
          // (ab har 60s retry hota hai; kamzor network par 5 tries me trip delete na ho)
          if !self.deviceInactive && !networkError { entry["retryCount"] = retryCount + 1 }
          remaining.append(entry)
        }
        group.leave()
      }
    }

    group.notify(queue: .main) {
      // Flush ke dauraan queue me aayi nayi entries mat khona
      let current = self.defaults.array(forKey: self.OFFLINE_QUEUE_KEY) as? [[String: Any]] ?? []
      let addedDuringFlush = current.filter {
        !flushedTimestamps.contains($0["timestamp"] as? Double ?? -1)
      }
      self.defaults.set(remaining + addedDuringFlush, forKey: self.OFFLINE_QUEUE_KEY)
      self.defaults.synchronize()
      self.isFlushingQueue = false
      print("📦 Offline queue flush complete. Remaining: \(remaining.count + addedDuringFlush.count)")
    }
  }

  // completion(success, transientFailure): network error / 5xx / 401 par retry count nahi badhta
  private func sendQueuedEntry(
    _ payload: [String: Any], token: String, completion: @escaping (Bool, Bool) -> Void
  ) {
    let kind = payload["kind"] as? String ?? "missing"
    let boundary = UUID().uuidString
    // guard let url = URL(string: "https://stage.mydomigo.com/api/trip-days") else {
    guard let url = URL(string: "https://stage.mydomigo.com/api/trip-days/v1") else {
      completion(false, false)
      return
    }

    var request = URLRequest(url: url)
    request.httpMethod = "POST"
    request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
    applyDeviceIdHeader(&request)
    request.setValue(
      "multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")

    var body = Data()
    func addField(_ name: String, _ value: String) {
      body.append("--\(boundary)\r\n".data(using: .utf8)!)
      body.append("Content-Disposition: form-data; name=\"\(name)\"\r\n\r\n".data(using: .utf8)!)
      body.append("\(value)\r\n".data(using: .utf8)!)
    }

    addField("kind", kind)
    addField("date", payload["date"] as? String ?? "")
    
    if kind == "missing" {
      addField("state", payload["state"] as? String ?? "")
      addField("originCity", payload["originCity"] as? String ?? "")
      addField("originCounty", payload["originCounty"] as? String ?? "")

      addField("destinationCity", payload["destinationCity"] as? String ?? "")
      addField("destinationCounty", payload["destinationCounty"] as? String ?? "")
      addField("typeOfDayId", "1")
      addField("isCommissionDay", "false")
      addField("isRemoteWork", "false")
      addField("remoteHours", "0")
      addField("isTravelling", "false")
      addField("hasProof", "false")
      addField("proofType", "other")
      addField("notes", "Auto-tracked missing day (offline recovery)")
      addField("creationType", payload["creationType"] as? String ?? "automatic")
      addField("attachments", "[]")
    }

    if kind == "trip" || kind == "city_change" {
      addField("originCity", payload["originCity"] as? String ?? "")
      addField("originState", payload["originState"] as? String ?? "")
      addField("destinationCity", payload["destinationCity"] as? String ?? "")
      addField("destinationState", payload["destinationState"] as? String ?? "")
      addField("originLat", "\(payload["originLat"] ?? 0)")
      addField("originLng", "\(payload["originLng"] ?? 0)")
      addField("destinationLat", "\(payload["destinationLat"] ?? 0)")
      addField("destinationLng", "\(payload["destinationLng"] ?? 0)")

      if let start = payload["startDate"] as? Double {
        addField("startDate", formatDate1(start))
      }

      if let end = payload["endDate"] as? Double {
        addField("endDate", formatDate1(end))
      }

      addField("typeOfDayId", "1")
      addField("isTravelling", kind == "city_change" ? "false" : "true")
      addField("tripTypeId", "1")
      addField("tripModeId", "1")
      addField("hasProof", "false")
      addField("proofType", "other")
      addField("notes", kind == "city_change" ? "" : "Offline trip sync")
      addField("creationType", payload["creationType"] as? String ?? "automatic")
      addField("attachments", "[]")
    }

    if kind == "county_change" {
      addField("originCounty", payload["originCounty"] as? String ?? "")
      addField("originState", payload["originState"] as? String ?? "")
      addField("destinationCounty", payload["destinationCounty"] as? String ?? "")
      addField("destinationState", payload["destinationState"] as? String ?? "")
      addField("originLat", "\(payload["originLat"] ?? 0)")
      addField("originLng", "\(payload["originLng"] ?? 0)")
      addField("destinationLat", "\(payload["destinationLat"] ?? 0)")
      addField("destinationLng", "\(payload["destinationLng"] ?? 0)")

      if let start = payload["startDate"] as? Double {
        addField("startDate", formatDate1(start))
      }

      if let end = payload["endDate"] as? Double {
        addField("endDate", formatDate1(end))
      }

      addField("typeOfDayId", "1")
      addField("isTravelling", "false")
      addField("tripTypeId", "1")
      addField("tripModeId", "1")
      addField("hasProof", "false")
      addField("proofType", "other")
      addField("notes", "")
      addField("creationType", payload["creationType"] as? String ?? "automatic")
      addField("attachments", "[]")
    }

    body.append("--\(boundary)--\r\n".data(using: .utf8)!)
    request.httpBody = body

    let endBackgroundTime = beginBackgroundTime("DomigoQueueFlush")
    URLSession.shared.dataTask(with: request) { [weak self] data, response, error in
      defer { endBackgroundTime() }
      self?.checkInactiveDevice(data)
      if error != nil {
        completion(false, true)
        return
      }
      let status = (response as? HTTPURLResponse)?.statusCode ?? 0
      let success = status >= 200 && status < 300
      if success {
        print("✅ Offline queue entry sent successfully for date: \(payload["date"] as? String ?? "")")
      }
      // Server down (5xx), token expire (401), timeout/rate-limit: entry ki galti nahi, retry
      // count mat badhao — warna 5 tries me trip delete ho jaati thi. Sirf baaki 4xx count hote hain.
      let transientFailure = status == 0 || status >= 500 || [401, 408, 429].contains(status)
      completion(success, transientFailure)
    }.resume()
  }

  // MARK: - Local GeoJSON Detection

  private func sanitizeStateFileName(_ state: String) -> String {
    return state.replacingOccurrences(of: " ", with: "")
}

  // Loads state boundaries from the app bundle. Supports two shapes:
  //   • New US format (src/geo/states.json → us-states.json): root is an array of
  //     { id, name, bbox, geometry }. bbox enables fast prefiltering.
  //   • Old GeoJSON FeatureCollection (India): root is an object with a "features" array.
  private func loadGeoJsonFeatures() -> [[String: Any]] {
    if let cached = geoJsonFeatures { return cached }

    let fileName: String
    let ext: String
    if geofencingCountry == "IN" {
      fileName = "india-states"
      ext = "geojson"
    } else {
      fileName = "us-states"
      ext = "json"
    }

    guard let url = Bundle.main.url(forResource: fileName, withExtension: ext),
      let data = try? Data(contentsOf: url),
      let parsed = try? JSONSerialization.jsonObject(with: data)
    else {
      print("Failed to load GeoJSON \(fileName).\(ext)")
      return []
    }

    let features: [[String: Any]]
    if let array = parsed as? [[String: Any]] {
      features = array
    } else if let obj = parsed as? [String: Any], let arr = obj["features"] as? [[String: Any]] {
      features = arr
    } else {
      print("Unexpected GeoJSON shape in \(fileName).\(ext)")
      return []
    }

    geoJsonFeatures = features
    print("GeoJSON loaded: \(features.count) features from \(fileName).\(ext)")
    return features
  }

  private func bboxSkips(_ feature: [String: Any], lat: Double, lng: Double) -> Bool {
    guard let bbox = feature["bbox"] as? [Double], bbox.count == 4 else { return false }
    return lng < bbox[0] || lng > bbox[2] || lat < bbox[1] || lat > bbox[3]
  }

  private func pointInGeometry(lat: Double, lng: Double, geometry: [String: Any]) -> Bool {
    guard let type = geometry["type"] as? String else { return false }
    if type == "Polygon", let coords = geometry["coordinates"] as? [[[Double]]] {
      return pointInPolygonRings(lat: lat, lng: lng, rings: coords)
    }
    if type == "MultiPolygon", let polys = geometry["coordinates"] as? [[[[Double]]]] {
      for poly in polys {
        if pointInPolygonRings(lat: lat, lng: lng, rings: poly) { return true }
      }
    }
    return false
  }

  private func isNorthAmericaGeofencing() -> Bool {
    return geofencingCountry == "US" || geofencingCountry == "CA" || geofencingCountry == "NA"
  }

  private func detectCanadianProvince(lat: Double, lng: Double) -> StateMatch? {
    guard isNorthAmericaGeofencing() else { return nil }
    guard let province = canadianProvinceBounds.first(where: {
      lng >= $0.minLng && lng <= $0.maxLng && lat >= $0.minLat && lat <= $0.maxLat
    }) else { return nil }
    return StateMatch(fips: province.code, name: province.name, countryCode: "CA")
  }

  private func detectStateFromGeoJSON(lat: Double, lng: Double) -> StateMatch? {
    let features = loadGeoJsonFeatures()
    let isIN = geofencingCountry == "IN"
    let detectedCountry = isIN ? "IN" : "US"

    for feature in features {
      if bboxSkips(feature, lat: lat, lng: lng) { continue }
      guard let geometry = feature["geometry"] as? [String: Any] else { continue }
      if !pointInGeometry(lat: lat, lng: lng, geometry: geometry) { continue }

      let name: String? = isIN
        ? (feature["properties"] as? [String: Any])?["ST_NM"] as? String
        : feature["name"] as? String
      let fips: String? = isIN ? nil : (feature["id"] as? String)
      guard let stateName = name else { return nil }
      return StateMatch(fips: fips, name: stateName, countryCode: detectedCountry)
    }
    return detectCanadianProvince(lat: lat, lng: lng)
  }

  // Loads counties for the given state FIPS (e.g. "06" for CA) from the bundle's
  // `counties/<FIPS>.json` (added to Xcode as a blue folder reference).
  // Returns nil if the file is missing (e.g. India has no county data bundled).
private func loadCountyFeatures(stateFips: String) -> [[String: Any]]? {
    print("👉 Loading counties for FIPS:", stateFips)
    if let cached = countyFeatureCache[stateFips] { return cached }

    // Try without subdirectory first
    guard let url = Bundle.main.url(forResource: stateFips, withExtension: "json"),
          let data = try? Data(contentsOf: url),
          let features = (try? JSONSerialization.jsonObject(with: data)) as? [[String: Any]]
    else {
        print("No county data for state \(stateFips)")
        return nil
    }

    countyFeatureCache[stateFips] = features
    print("Counties loaded: \(features.count) features for state \(stateFips)")
    return features
}

private func loadCityFeatures(stateName: String) -> [[String: Any]]? {

    let safeStateName =
        sanitizeStateFileName(stateName)

    if let cached = cityFeatureCache[safeStateName] {
        return cached
    }

    guard let url = Bundle.main.url(
        forResource: safeStateName,
        withExtension: "json",
        // subdirectory: "cities"
    ) else {

        print("❌ No city data for \(safeStateName)")
        return nil
    }

    do {

        let data = try Data(contentsOf: url)

        guard let json =
            try JSONSerialization.jsonObject(with: data)
                as? [String: Any],

              let features =
                json["features"] as? [[String: Any]]
        else {
            return nil
        }

        cityFeatureCache[safeStateName] = features

        print("✅ Cities loaded: \(features.count) for \(safeStateName)")

        return features

    } catch {

        print("❌ Failed loading city data:", error)

        return nil
    }
}

  private func detectCountyFromGeoJSON(stateFips: String, lat: Double, lng: Double) -> CountyMatch? {
    guard let features = loadCountyFeatures(stateFips: stateFips) else { return nil }
    for feature in features {
      if bboxSkips(feature, lat: lat, lng: lng) { continue }
      guard let geometry = feature["geometry"] as? [String: Any] else { continue }
      if !pointInGeometry(lat: lat, lng: lng, geometry: geometry) { continue }
      guard let fips = feature["id"] as? String,
            let name = feature["name"] as? String else { continue }
            
      return CountyMatch(fips: fips, name: name)
    }
    return nil
  }

  private func detectCityFromGeoJSON(
    stateName: String,
    lat: Double,
    lng: Double
) -> String? {

    guard let features =
        loadCityFeatures(stateName: stateName)
    else {
        return nil
    }

    for feature in features {

        if bboxSkips(feature, lat: lat, lng: lng) {
            continue
        }

        guard let geometry =
            feature["geometry"] as? [String: Any]
        else {
            continue
        }

        if !pointInGeometry(
            lat: lat,
            lng: lng,
            geometry: geometry
        ) {
            continue
        }

        guard let properties =
            feature["properties"] as? [String: Any]
        else {
            continue
        }

        if let city =
            properties["NAME"] as? String {

            return city
        }
    }

    return nil
}

  private func seedUsBoundaryState(
    state: StateMatch,
    lat: Double,
    lng: Double,
    now: TimeInterval
  ) {
    guard state.countryCode == "US", let stateFips = state.fips else {
      previousCountyFips = ""
      previousCountyName = ""
      previousCountyEnterTime = 0
      previousDetectedCity = ""
      previousCityEnterTime = 0
      return
    }

    if let county = detectCountyFromGeoJSON(stateFips: stateFips, lat: lat, lng: lng) {
      previousCountyFips = county.fips
      previousCountyName = county.name
      previousCountyEnterTime = now
      print("📍 County seeded: \(county.name)")
    } else {
      // Naye state me county nahi mili: pichhle state ki county mat rakho, warna agli
      // location par "Chittenden, Georgia → Clayton, Georgia" jaisa galat county change banta hai
      previousCountyFips = ""
      previousCountyName = ""
      previousCountyEnterTime = 0
    }

    if let city = detectCityFromGeoJSON(stateName: state.name, lat: lat, lng: lng) {
      previousDetectedCity = city
      previousCityEnterTime = now
      if previousCity.isEmpty {
        previousCity = city
      }
      print("🏙️ City seeded: \(city)")
    } else {
      // Same reason: pichhle state ki city naye state ke saath mix na ho
      previousDetectedCity = ""
      previousCityEnterTime = 0
    }
  }

  private func pointInPolygonRings(lat: Double, lng: Double, rings: [[[Double]]]) -> Bool {
    guard !rings.isEmpty else { return false }
    if !pointInRing(lat: lat, lng: lng, ring: rings[0]) { return false }
    for h in 1..<rings.count {
      if pointInRing(lat: lat, lng: lng, ring: rings[h]) { return false }
    }
    return true
  }

  private func pointInRing(lat: Double, lng: Double, ring: [[Double]]) -> Bool {
    var inside = false
    let n = ring.count
    var j = n - 1
    for i in 0..<n {
      let xi = ring[i][0]
      let yi = ring[i][1]
      let xj = ring[j][0]
      let yj = ring[j][1]
      if ((yi > lat) != (yj > lat)) && (lng < (xj - xi) * (lat - yi) / (yj - yi) + xi) {
        inside = !inside
      }
      j = i
    }
    return inside
  }

  private func processWithLocalGeoJSON(lat: Double, lng: Double) {
    let location = CLLocation(
      latitude: lat,
      longitude: lng
      )
    checkAndSendHoursAPI(location: location)
    flushOfflineQueueIfDue()
    guard let detectedMatch = detectStateFromGeoJSON(lat: lat, lng: lng)
    else {
      print("local_native: no state detected", lat, lng)
      return
    }

    let detectedState = displayStateName(detectedMatch.name)
    let match = StateMatch(
      fips: detectedMatch.fips,
      name: detectedState,
      countryCode: detectedMatch.countryCode
    )
    let detectedCountry = match.countryCode
    print("local_native: detected state", detectedState)
    print("👉 Detected state name:", match.name)
    print("👉 Detected state FIPS:", match.fips ?? "nil")

    if currentStateName.lowercased() != detectedState.lowercased() {
      currentStateName = detectedState
    }

    // Snapshot origin values before sending any async heartbeat.
    // State/county/city trips must use these, not the newly detected state.
    let snapshotState = displayStateName(previousStateName)
    let snapshotCity = previousCity
    let snapshotLat = previousLat
    let snapshotLng = previousLng
    let snapshotEnterTime = previousEnterTime
    let snapshotCountyFips = previousCountyFips
    let snapshotCountyName = previousCountyName
    let snapshotCountyEnterTime = previousCountyEnterTime
    let snapshotDetectedCity = previousDetectedCity
    let snapshotCityEnterTime = previousCityEnterTime

    sendLocationPing(
      lat: lat,
      lng: lng,
      state: detectedState,
      stateCode: match.fips ?? detectedState,
      countryCode: detectedCountry
    )
    let currentTimeMs = Date().timeIntervalSince1970 * 1000

    // First-time init: no previous state before this call.
    if snapshotState.isEmpty {
      createMissedTripFromBackupIfNeeded(
        match: match, lat: lat, lng: lng, now: currentTimeMs)
      previousStateName = detectedState
      previousLat = lat
      previousLng = lng
      previousEnterTime = currentTimeMs
      seedUsBoundaryState(state: match, lat: lat, lng: lng, now: currentTimeMs)
      saveState()
      print("Initialized first state: \(detectedState)")
      // Signup / login wale din ka starting day abhi bana do, raat 12 baje ka wait nahi
      DispatchQueue.main.async { self.createTodaysMissingDay() }
      return
    }

    // SAME STATE (case-insensitive, using snapshot before any current tick update)
    if detectedState.lowercased() == snapshotState.lowercased() {
        // Din ki pehli location par aaj ka starting day (agar abhi tak nahi bana). Main queue par,
        // taaki midnight timer ke saath ek hi din ka do baar na bane.
        DispatchQueue.main.async { self.createTodaysMissingDay() }
        if previousStateName != detectedState {
            previousStateName = detectedState
            currentStateName = detectedState
            saveState()
        }

        if !cityChangeEventsEnabled {
            return
        }
        if detectedCountry != "US" {
            return
        }

      //  let stateFips = detectedState
      guard let stateFips = match.fips else {
    print("❌ Missing FIPS for state:", match.name)
    return
}

loadCountyFeatures(stateFips: stateFips) // ✅ CORREC
        guard let county = detectCountyFromGeoJSON(stateFips: stateFips, lat: lat, lng: lng) else { return }
print("📍 county: \(county)")
        // Saved county kisi aur state ki hai (county FIPS ke pehle 2 digit = state FIPS).
        // Ye county change nahi, state change ke baad ka stale data hai: bina trip reseed karo.
        let countyFromOtherState =
            !previousCountyFips.isEmpty && !previousCountyFips.hasPrefix(stateFips)
        if countyFromOtherState {
            print("⚠️ Stale county from another state (\(previousCountyName)) - reseeding")
            previousDetectedCity = ""
            previousCityEnterTime = 0
        }

        // first time seed
        if previousCountyFips.isEmpty || countyFromOtherState {
            previousCountyFips = county.fips
            previousCountyName = county.name
            if let detectedCity = detectCityFromGeoJSON(
                stateName: detectedState,
                lat: lat,
                lng: lng
            ) {
                previousDetectedCity = detectedCity
                previousCityEnterTime = Date().timeIntervalSince1970 * 1000
            }
            previousCountyEnterTime = Date().timeIntervalSince1970 * 1000
            saveState()
            print("📍 Initial county: \(county.name)")
            return
        }

        if county.fips == previousCountyFips {

            guard let detectedCity = detectCityFromGeoJSON(
                stateName: detectedState,
                lat: lat,
                lng: lng
            ) else {
                return
            }

            // first city seed
            if previousDetectedCity.isEmpty {

                previousDetectedCity = detectedCity
                previousCityEnterTime =
                    Date().timeIntervalSince1970 * 1000

                saveState()
                print("🏙️ Initial city: \(detectedCity)")
                return
            }

            // same city
            if detectedCity.lowercased()
                == previousDetectedCity.lowercased() {

                return
            }

            // city changed
            handleCityTransition(
                state: detectedState,
                oldCity: previousDetectedCity,
                newCity: detectedCity,
                lat: lat,
                lng: lng
            )

            return
        }

        let oldCity = previousDetectedCity.isEmpty ? previousCity : previousDetectedCity
        handleCountyTransition(state: detectedState, newCounty: county, lat: lat, lng: lng)

        if let detectedCity = detectCityFromGeoJSON(
            stateName: detectedState,
            lat: lat,
            lng: lng
        ) {
            if oldCity.isEmpty {
                previousDetectedCity = detectedCity
                previousCityEnterTime = Date().timeIntervalSince1970 * 1000
                saveState()
            } else if detectedCity.lowercased() != oldCity.lowercased() {
                handleCityTransition(
                    state: detectedState,
                    oldCity: oldCity,
                    newCity: detectedCity,
                    lat: lat,
                    lng: lng
                )
            }
        } else {
            reverseGeocodeCityAfterCountyChange(
                state: detectedState,
                oldCity: oldCity,
                lat: lat,
                lng: lng
            )
        }
        return
    }

    if isTransitionInProgress {
      print("⛔ Transition already in progress — skipping")
      return
    }

    print("🚗 STATE CHANGED: \(snapshotState) → \(detectedState)")

    isTransitionInProgress = true
    stateChangeDetectedTime = 0

    // Use snapshots (captured before checkAndSendToAPI) for correct origin values.
    let originState = snapshotState
    let originLat = snapshotLat
    let originLng = snapshotLng
    let originBoundaryCity = snapshotDetectedCity.isEmpty ? snapshotCity : snapshotDetectedCity
    let originCity = originBoundaryCity.isEmpty ? snapshotCity : originBoundaryCity
    // let originCity = snapshotCity.isEmpty ? snapshotDetectedCity : snapshotCity
    let originBoundaryCityStart = snapshotCityEnterTime > 0 ? snapshotCityEnterTime : snapshotEnterTime
    let startTime = originBoundaryCityStart
    let stateTripEndTime = currentTimeMs

    if detectedCountry == "US" {
      sendUsBoundaryTripsForStateChange(
        state: match,
        lat: lat,
        lng: lng,
        now: stateTripEndTime,
        originState: originState,
        originLat: originLat,
        originLng: originLng,
        originCountyFips: snapshotCountyFips,
        originCountyName: snapshotCountyName,
        originCountyEnterTime: snapshotCountyEnterTime,
        originCity: originBoundaryCity,
        originCityEnterTime: originBoundaryCityStart
      )
    }

    let isOnline = isInternetAvailable()

    if isOnline {
      let location = CLLocation(latitude: lat, longitude: lng)

      // Guards against both the timeout and the geocode callback firing (only the
      // first one should act). Local `var` captured by reference in both closures.
      var transitionResolved = false
      let geocodeTimeoutSeconds = 15.0
      // App background me suspend ho gaya to ye 15s ka wait (aur trip) atka reh jaata tha
      let endTransitionTime = beginBackgroundTime("DomigoStateTransition")

      // Safety net: isInternetAvailable() only checks the network interface, not
      // whether requests actually complete. On a weak/dropped signal (e.g. driving
      // through low-coverage area) reverseGeocodeLocation's callback may never fire,
      // which used to leave isTransitionInProgress stuck true forever — silently
      // dropping this trip AND blocking every future state change until app restart.
      DispatchQueue.main.asyncAfter(deadline: .now() + geocodeTimeoutSeconds) { [weak self] in
        guard let self = self, !transitionResolved else { return }
        transitionResolved = true
        print("⏱️ Reverse geocode timed out after \(geocodeTimeoutSeconds)s — using local city detection")

        let destinationCity =
          self.detectCityFromGeoJSON(stateName: detectedState, lat: lat, lng: lng)
          ?? (self.previousDetectedCity.isEmpty ? detectedState : self.previousDetectedCity)

        self.createTrip(
          originCity: originCity,
          originState: originState,
          originLat: originLat,
          originLng: originLng,
          destinationCity: destinationCity,
          destinationState: detectedState,
          destinationLat: lat,
          destinationLng: lng,
          startDate: startTime,
          endDate: stateTripEndTime
        )

        self.previousLat = lat
        self.previousLng = lng
        self.previousCity = destinationCity
        self.previousStateName = detectedState
        self.currentStateName = detectedState
        if detectedCountry == "US" {
          self.seedUsBoundaryState(state: match, lat: lat, lng: lng, now: stateTripEndTime)
        } else {
          self.previousDetectedCity = ""
          self.previousCityEnterTime = 0
          self.previousCountyFips = ""
          self.previousCountyName = ""
          self.previousCountyEnterTime = 0
        }
        self.previousEnterTime = stateTripEndTime
        self.lastTripProcessedTime = stateTripEndTime
        self.isTransitionInProgress = false
        self.saveState()
        endTransitionTime()
      }

      geocoder.reverseGeocodeLocation(location) { [weak self] placemarks, error in
        guard let self = self else { return }
        // Normalize onto main queue so the transitionResolved check-and-set below
        // can't race with the timeout block above.
        DispatchQueue.main.async {
          guard !transitionResolved else { return }
          transitionResolved = true

          let geocodedCity = placemarks?.first?.locality ?? ""
          let destinationCity =
            geocodedCity.isEmpty
            ? (self.detectCityFromGeoJSON(stateName: detectedState, lat: lat, lng: lng)
                ?? (self.previousDetectedCity.isEmpty ? detectedState : self.previousDetectedCity))
            : geocodedCity

          self.createTrip(
            originCity: originCity,
            originState: originState,
            originLat: originLat,
            originLng: originLng,
            destinationCity: destinationCity,
            destinationState: detectedState,
            destinationLat: lat,
            destinationLng: lng,
            startDate: startTime,
            endDate: stateTripEndTime
          )

          self.previousLat = lat
          self.previousLng = lng
          self.previousCity = destinationCity
          self.previousStateName = detectedState
          self.currentStateName = detectedState
          // RESET CITY TRACKING
          if detectedCountry == "US" {
            self.seedUsBoundaryState(state: match, lat: lat, lng: lng, now: stateTripEndTime)
          } else {
            self.previousDetectedCity = ""
            self.previousCityEnterTime = 0
            self.previousCountyFips = ""
            self.previousCountyName = ""
            self.previousCountyEnterTime = 0
          }
          self.previousEnterTime = stateTripEndTime
          self.lastTripProcessedTime = stateTripEndTime
          self.isTransitionInProgress = false
          self.saveState()
          endTransitionTime()
        }
      }
    } else {
      // Resolve destination city from bundled GeoJSON at the NEW location — works fully
      // offline. Previously this reused previousDetectedCity (the ORIGIN's city, seeded
      // only after createTrip ran), so offline trips always showed the old city.
      let offlineDestinationCity =
        detectCityFromGeoJSON(stateName: detectedState, lat: lat, lng: lng) ?? ""

      createTrip(
        originCity: originCity.isEmpty ? originState : originCity,
        originState: originState,
        originLat: originLat,
        originLng: originLng,
        destinationCity: offlineDestinationCity.isEmpty ? detectedState : offlineDestinationCity,
        destinationState: detectedState,
        destinationLat: lat,
        destinationLng: lng,
        startDate: startTime,
        endDate: stateTripEndTime
      )

      previousLat = lat
      previousLng = lng
      // RESET CITY TRACKING
      if detectedCountry == "US" {
        seedUsBoundaryState(state: match, lat: lat, lng: lng, now: stateTripEndTime)
        previousCity = offlineDestinationCity.isEmpty ? detectedState : offlineDestinationCity
      } else {
        previousCity = ""
        previousDetectedCity = ""
        previousCityEnterTime = 0
        previousCountyFips = ""
        previousCountyName = ""
        previousCountyEnterTime = 0
      }
      previousStateName = detectedState
      currentStateName = detectedState
      previousEnterTime = stateTripEndTime
      lastTripProcessedTime = stateTripEndTime
      isTransitionInProgress = false
      saveState()
    }
  }

  // Backup mechanism: tracking state khali hai (reset / logout-login / app data reset) lekin
  // isi user ka last confirmed state kisi aur state ka hai → beech ka cross-border trip miss
  // ho gaya. Wo trip yaha bana do, taaki naya state dashboard/calendar me aa jaaye.
  private func createMissedTripFromBackupIfNeeded(
    match: StateMatch, lat: Double, lng: Double, now: TimeInterval
  ) {
    let detectedState = match.name
    let activeUserId = defaults.string(forKey: ACTIVE_USER_ID_KEY) ?? ""
    guard !activeUserId.isEmpty,
      let backup = defaults.dictionary(forKey: LAST_CONFIRMED_STATE_KEY),
      backup["userId"] as? String == activeUserId,
      let backupState = backup["state"] as? String, !backupState.isEmpty,
      stateComparisonKey(backupState) != stateComparisonKey(detectedState)
    else { return }

    let backupCity = backup["city"] as? String ?? ""
    let backupLat = backup["lat"] as? Double ?? 0
    let backupLng = backup["lng"] as? Double ?? 0
    let backupEnterTime = backup["enterTime"] as? Double ?? 0
    let destinationCity =
      detectCityFromGeoJSON(stateName: detectedState, lat: lat, lng: lng) ?? detectedState

    let backupStartTime = backupEnterTime > 0 ? backupEnterTime : now

    print("🛟 Backup: missed state change \(backupState) → \(detectedState) - creating trip")

    // Normal state change jaisa hi: county_change + city_change bhi bhejo
    if match.countryCode == "US" {
      sendUsBoundaryTripsForStateChange(
        state: match,
        lat: lat,
        lng: lng,
        now: now,
        originState: displayStateName(backupState),
        originLat: backupLat != 0 ? backupLat : nil,
        originLng: backupLng != 0 ? backupLng : nil,
        originCountyFips: backup["countyFips"] as? String ?? "",
        originCountyName: backup["countyName"] as? String ?? "",
        originCountyEnterTime: backup["countyEnterTime"] as? Double ?? 0,
        originCity: backupCity,
        originCityEnterTime: backupStartTime
      )
    }

    createTrip(
      originCity: backupCity.isEmpty ? displayStateName(backupState) : backupCity,
      originState: displayStateName(backupState),
      originLat: backupLat != 0 ? backupLat : nil,
      originLng: backupLng != 0 ? backupLng : nil,
      destinationCity: destinationCity,
      destinationState: detectedState,
      destinationLat: lat,
      destinationLng: lng,
      startDate: backupStartTime,
      endDate: now
    )
  }

  private func sendUsBoundaryTripsForStateChange(
    state: StateMatch,
    lat: Double,
    lng: Double,
    now: TimeInterval,
    originState: String,
    originLat: Double?,
    originLng: Double?,
    originCountyFips: String,
    originCountyName: String,
    originCountyEnterTime: TimeInterval,
    originCity: String,
    originCityEnterTime: TimeInterval
  ) {
    guard cityChangeEventsEnabled, state.countryCode == "US", let stateFips = state.fips else {
      return
    }

    let newCounty = detectCountyFromGeoJSON(stateFips: stateFips, lat: lat, lng: lng)
    let newCity = detectCityFromGeoJSON(stateName: state.name, lat: lat, lng: lng)
    let formatter = DateFormatter()
    formatter.dateFormat = "yyyy-MM-dd"
    let today = formatter.string(from: Date())

    if let county = newCounty,
      !originCountyFips.isEmpty,
      county.fips != originCountyFips
    {
      let originCountyStart = originCountyEnterTime > 0 ? originCountyEnterTime : previousEnterTime
      let countyKey = "state_\(originCountyFips)_\(county.fips)_\(originCountyStart)"

      if countyKey != lastCityChangeKey {
        lastCityChangeKey = countyKey
        print("COUNTY CHANGED WITH STATE: \(originCountyName) -> \(county.name)")

        sendTripFormData(
          kind: "county_change",
          date: today,
          typeOfDayId: 1,
          isCommissionDay: false,
          isRemoteWork: false,
          remoteHours: 0,
          isTravelling: false,
          tripTypeId: 1,
          tripModeId: 1,
          confirmationNo: "",
          vendor: "",
          hasProof: false,
          proofType: "other",
          notes: "",
          creationType: "automatic",
          remoteLocation: "",
          stateId: state.name,
          isUpdated: false,
          originCity: nil,
          originCounty: originCountyName,
          originState: originState,
          originLat: originLat,
          originLng: originLng,
          destinationCity: nil,
          destinationCounty: county.name,
          destinationState: state.name,
          destinationLat: lat,
          destinationLng: lng,
          startDate: originCountyStart,
          endDate: now
        )
      }
    }

    if let city = newCity {
      sendCityChangeByName(
        state: state.name,
        destinationCity: city,
        lat: lat,
        lng: lng,
        now: now,
        originState: originState,
        originLat: originLat,
        originLng: originLng,
        originCity: originCity,
        originCityStart: originCityEnterTime
      )
    } else {
      reverseGeocodeCityForStateChange(
        state: state.name,
        lat: lat,
        lng: lng,
        now: now,
        originState: originState,
        originLat: originLat,
        originLng: originLng,
        originCity: originCity,
        originCityStart: originCityEnterTime
      )
    }

    // Naye state ki county/city na mile to pichhle state wali saaf karo (origin values upar
    // parameters me already pass ho chuki hain, reverse geocode wala path bhi unhi ko use karta hai)
    if let county = newCounty {
      previousCountyFips = county.fips
      previousCountyName = county.name
      previousCountyEnterTime = now
    } else {
      previousCountyFips = ""
      previousCountyName = ""
      previousCountyEnterTime = 0
    }

    if let city = newCity {
      previousDetectedCity = city
      previousCityEnterTime = now
    } else {
      previousDetectedCity = ""
      previousCityEnterTime = 0
    }
  }

  private func reverseGeocodeCityAfterCountyChange(
    state: String,
    oldCity: String,
    lat: Double,
    lng: Double
  ) {
    reverseGeocodeCityName(lat: lat, lng: lng) { [weak self] city in
      guard let self = self, !city.isEmpty else { return }

      if oldCity.isEmpty {
        self.previousDetectedCity = city
        self.previousCityEnterTime = Date().timeIntervalSince1970 * 1000
        self.saveState()
      } else if city.lowercased() != oldCity.lowercased() {
        self.handleCityTransition(
          state: state,
          oldCity: oldCity,
          newCity: city,
          lat: lat,
          lng: lng
        )
      }
    }
  }

  private func reverseGeocodeCityForStateChange(
    state: String,
    lat: Double,
    lng: Double,
    now: TimeInterval,
    originState: String,
    originLat: Double?,
    originLng: Double?,
    originCity: String,
    originCityStart: TimeInterval
  ) {
    reverseGeocodeCityName(lat: lat, lng: lng) { [weak self] city in
      guard let self = self, !city.isEmpty else { return }

      self.sendCityChangeByName(
        state: state,
        destinationCity: city,
        lat: lat,
        lng: lng,
        now: now,
        originState: originState,
        originLat: originLat,
        originLng: originLng,
        originCity: originCity,
        originCityStart: originCityStart
      )
    }
  }

  private func reverseGeocodeCityName(
    lat: Double,
    lng: Double,
    completion: @escaping (String) -> Void
  ) {
    guard isInternetAvailable() else {
      completion("")
      return
    }

    let location = CLLocation(latitude: lat, longitude: lng)
    CLGeocoder().reverseGeocodeLocation(location) { placemarks, error in
      guard error == nil, let placemark = placemarks?.first else {
        completion("")
        return
      }

      let city =
        placemark.locality ??
        placemark.subLocality ??
        placemark.name ??
        ""

      completion(city)
    }
  }

  private func sendCityChangeByName(
    state: String,
    destinationCity: String,
    lat: Double,
    lng: Double,
    now: TimeInterval,
    originState: String,
    originLat: Double?,
    originLng: Double?,
    originCity: String? = nil,
    originCityStart: TimeInterval? = nil
  ) {
    let resolvedOriginCity = (originCity ?? (previousDetectedCity.isEmpty ? previousCity : previousDetectedCity))
      .trimmingCharacters(in: .whitespacesAndNewlines)
    let resolvedOriginCityStart =
      originCityStart ?? (previousCityEnterTime > 0 ? previousCityEnterTime : previousEnterTime)
    let cityKey = "city_\(resolvedOriginCity)_\(destinationCity)_\(resolvedOriginCityStart)"
    let cityChanged =
      !resolvedOriginCity.isEmpty
      && destinationCity.lowercased() != resolvedOriginCity.lowercased()

    if !cityChanged || cityKey == lastCityChangeKey {
      if resolvedOriginCity.isEmpty {
        previousDetectedCity = destinationCity
        previousCityEnterTime = now
        saveState()
      }
      return
    }

    lastCityChangeKey = cityKey

    let formatter = DateFormatter()
    formatter.dateFormat = "yyyy-MM-dd"
    let today = formatter.string(from: Date())

    sendTripFormData(
      kind: "city_change",
      date: today,
      typeOfDayId: 1,
      isCommissionDay: false,
      isRemoteWork: false,
      remoteHours: 0,
      isTravelling: false,
      tripTypeId: 1,
      tripModeId: 1,
      confirmationNo: "",
      vendor: "",
      hasProof: false,
      proofType: "other",
      notes: "",
      creationType: "automatic",
      remoteLocation: "",
      stateId: state,
      isUpdated: false,
      originCity: resolvedOriginCity,
      originCounty: nil,
      originState: originState,
      originLat: originLat,
      originLng: originLng,
      destinationCity: destinationCity,
      destinationCounty: nil,
      destinationState: state,
      destinationLat: lat,
      destinationLng: lng,
      startDate: resolvedOriginCityStart,
      endDate: now
    )

    previousDetectedCity = destinationCity
    previousCity = destinationCity
    previousCityEnterTime = now
    saveState()
  }

  private func handleCountyTransition(
    state: String,
    newCounty: CountyMatch,
    lat: Double,
    lng: Double
) {
      print("🏙️ COUNTY CHANGE",newCounty)
    let now = Date().timeIntervalSince1970 * 1000

    // if countyChangeDetectedTime == 0 {
    //     countyChangeDetectedTime = now
    //     return
    // }

    // countyChangeDetectedTime = 0

    // Android currently keeps this min-stay disabled and relies on the
    // two-hit debounce above, so iOS follows the same behavior.
    // if now - previousCountyEnterTime < MIN_COUNTY_STAY_MS {
    //     print("⏱️ County stay too short")
    //     return
    // }
 print("🏙️ COUNTY CHANGE2",newCounty)
    let key = "\(previousCountyFips)_\(newCounty.fips)_\(previousCountyEnterTime)"
    if key == lastCityChangeKey { return }
 print("🏙️ COUNTY CHANGE3",newCounty)
    lastCityChangeKey = key
 print("🏙️ COUNTY CHANGE4",newCounty)
    let originCounty = previousCountyName
    let originEnterTime = previousCountyEnterTime

    print("🏙️ COUNTY CHANGE5: \(originCounty) → \(newCounty.name)")

    var eventData: [String: Any] = [:]
    eventData["fromCounty"] = originCounty
    eventData["toCounty"] = newCounty.name
    eventData["state"] = state
    eventData["lat"] = lat
    eventData["lng"] = lng
    eventData["timestamp"] = now

    safeSendEvent(withName: "onCityChangeDetected", body: eventData)

    previousCountyEnterTime = now
    previousCountyFips = newCounty.fips
    previousCountyName = newCounty.name
    saveState()

    let formatter = DateFormatter()
    formatter.dateFormat = "yyyy-MM-dd"
    let today = formatter.string(from: Date())

    sendTripFormData(
      kind: "county_change",
      date: today,
      typeOfDayId: 1,
      isCommissionDay: false,
      isRemoteWork: false,
      remoteHours: 0,
      isTravelling: false,
      tripTypeId: 1,
      tripModeId: 1,
      confirmationNo: "",
      vendor: "",
      hasProof: false,
      proofType: "other",
      notes: "",
      creationType: "automatic",
      remoteLocation: "",
      stateId: state,
      isUpdated: false,
      originCity: nil,
      originCounty: originCounty,
      originState: state,
      originLat: previousLat,
      originLng: previousLng,
      destinationCity: nil,
      destinationCounty: newCounty.name,
      destinationState: state,
      destinationLat: lat,
      destinationLng: lng,
      startDate: originEnterTime,
      endDate: now
    )
}

private func handleCityTransition(
    state: String,
    oldCity: String,
    newCity: String,
    lat: Double,
    lng: Double
) {

    let now =
        Date().timeIntervalSince1970 * 1000

        // Ignore fake transition like:
        // Florida -> Daytona Beach
        // where oldCity is actually state name

        if oldCity
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
        ==
        state
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased() {

            print("⚠️ Ignoring fake city transition from state name")

            previousDetectedCity = newCity
            previousCity = newCity
            previousCityEnterTime = now
            saveState()
            return
        }

    let originCityStart =
        previousCityEnterTime > 0 ? previousCityEnterTime : previousEnterTime

    let key =
        "\(oldCity)_\(newCity)_\(originCityStart)"

    if key == lastCityChangeKey {
        return
    }

    lastCityChangeKey = key

    print("🏙️ CITY CHANGE: \(oldCity) → \(newCity)")

    safeSendEvent(
        withName: "onCityChangeDetected",
        body: [
            "fromCounty": oldCity,
            "toCounty": newCity,
            "state": state,
            "lat": lat,
            "lng": lng,
            "timestamp": now
        ]
    )

    let formatter = DateFormatter()
    formatter.dateFormat = "yyyy-MM-dd"

    let today =
        formatter.string(from: Date())

    sendTripFormData(
        kind: "city_change",
        date: today,
        typeOfDayId: 1,
        isCommissionDay: false,
        isRemoteWork: false,
        remoteHours: 0,
        isTravelling: false,
        tripTypeId: 1,
        tripModeId: 1,
        confirmationNo: "",
        vendor: "",
        hasProof: false,
        proofType: "other",
        notes: "",
        creationType: "automatic",
        remoteLocation: "",
        stateId: state,
        isUpdated: false,
        originCity: oldCity,
        originCounty: nil,
        originState: state,
        originLat: previousLat,
        originLng: previousLng,
        destinationCity: newCity,
        destinationCounty: nil,
        destinationState: state,
        destinationLat: lat,
        destinationLng: lng,
        startDate: originCityStart,
        endDate: now
    )

    previousDetectedCity = newCity
    previousCityEnterTime = now
    saveState()
}

  private func createTrip(
    originCity: String?,
    originState: String?,
    originLat: Double?,
    originLng: Double?,
    destinationCity: String?,
    destinationState: String?,
    destinationLat: Double?,
    destinationLng: Double?,
    startDate: TimeInterval?,
    endDate: TimeInterval?
  ) {
    let formatter = DateFormatter()
    formatter.dateFormat = "yyyy-MM-dd"
    let today = formatter.string(from: Date())
    let tripStartTime =
    previousCityEnterTime > 0
        ? previousCityEnterTime
        : previousEnterTime

    sendTripFormData(
      kind: "trip",
      date: today,
      typeOfDayId: 1,
      isCommissionDay: false,
      isRemoteWork: false,
      remoteHours: 0,
      isTravelling: true,
      tripTypeId: 1,
      tripModeId: 1,
      confirmationNo: "",
      vendor: "",
      hasProof: false,
      proofType: "other",
      notes: "Auto-tracked trip",
      creationType: "automatic",
      remoteLocation: "",
      stateId: nil,
      isUpdated:false,
      originCity: originCity,
      originCounty: nil,
      originState: originState,
      originLat: originLat,
      originLng: originLng,
      destinationCity: destinationCity,
      destinationCounty: nil,
      destinationState: destinationState,
      destinationLat: destinationLat,
      destinationLng: destinationLng,
      startDate: startDate ?? tripStartTime,
      endDate: endDate
    )
  }

  deinit {
    monitor.cancel()
    realTimeTimer?.invalidate()
    midnightCheckTimer?.cancel()
    NotificationCenter.default.removeObserver(self)
  }
}

// MARK: - Location Alerts (Settings > Notifications > "Location")
//
// Ye banner notifications app khud bhejta hai (backend nahi), kyunki ye conditions sirf phone
// par pata chalti hain:
//   1. Forget Something? Your location tracking disabled   -> location permission denied / Location Services off
//   2. Your Location tracking is not set to always          -> permission "While Using the App" hai, "Always" nahi
//   3. You have a missing location                          -> ek poore din koi location nahi aayi
//   4. Oops! We detected Location spoofing                  -> simulated (fake GPS) location aayi
//
// Sirf tab jab user ne tracking chalu ki hai (logged in, active device) aur Settings me "Location"
// toggle on hai. Har alert ka cooldown hai. iOS app band hone par code nahi chala sakta, isliye
// "missing location" pehle se schedule hoti hai: har din pehli location aane par notification
// parso subah 9 baje ke liye dobara lagti hai. Kal ek bhi location aa gayi to wo phir aage
// khisak jaati hai; nahi aayi to parso 9 baje apne aap dikh jaati hai.
final class LocationAlerts {
  static let shared = LocationAlerts()

  // 🧪 TESTING SWITCH: Xcode .gpx / simulated location se test karte waqt false karo (spoofing alert band).
  // Build dene se pehle wapas true karna mat bhoolna.
  private let SPOOF_DETECTION_ENABLED = true

  enum Alert: String, CaseIterable {
    case trackingDisabled
    case notAlways
    case missingLocation
    case spoofing

    var title: String {
      switch self {
      case .trackingDisabled: return "Forget Something?"
      case .notAlways: return "Location Tracking"
      case .missingLocation: return "Missing Location"
      case .spoofing: return "Oops!"
      }
    }

    var body: String {
      switch self {
      case .trackingDisabled: return "Your location tracking disabled"
      case .notAlways: return "Your Location tracking is not set to always"
      case .missingLocation: return "You have a missing location"
      case .spoofing: return "We detected Location spoofing"
      }
    }

    var cooldown: TimeInterval {
      switch self {
      case .trackingDisabled: return 12 * 60 * 60
      case .notAlways: return 24 * 60 * 60
      case .missingLocation: return 0
      case .spoofing: return 6 * 60 * 60
      }
    }

    var identifier: String { "domigo_location_alert_\(rawValue)" }
  }

  private let defaults = UserDefaults.standard
  private let ENABLED_KEY = "LocationAlerts_enabled"
  private let TRACKING_ACTIVE_KEY = "LocationAlerts_trackingActive"
  private let LAST_RECORDED_DAY_KEY = "LocationAlerts_lastRecordedDay"
  private let LAST_SENT_PREFIX = "LocationAlerts_lastSent_"
  private let MISSING_ALERT_HOUR = 9
  private let lock = NSLock()

  private init() {}

  // MARK: Settings / tracking state

  // Default true: JS app khulte hi backend ki asli value bhej deta hai
  var isEnabled: Bool {
    defaults.object(forKey: ENABLED_KEY) as? Bool ?? true
  }

  var isTrackingActive: Bool {
    defaults.bool(forKey: TRACKING_ACTIVE_KEY)
  }

  // Settings ka "Location" toggle (JS GET/PATCH notification-preferences ke baad bhejta hai)
  func setEnabled(_ enabled: Bool) {
    defaults.set(enabled, forKey: ENABLED_KEY)
    print("🔔 Location alerts enabled = \(enabled)")
    if enabled {
      scheduleMissingLocationAlert()
    } else {
      let ids = Alert.allCases.map { $0.identifier }
      let center = UNUserNotificationCenter.current()
      center.removePendingNotificationRequests(withIdentifiers: ids)
      center.removeDeliveredNotifications(withIdentifiers: ids)
    }
  }

  // Tracking start (login) par true, stop / logout / inactive device par false
  func setTrackingActive(_ active: Bool) {
    let wasActive = isTrackingActive
    defaults.set(active, forKey: TRACKING_ACTIVE_KEY)
    if active {
      // Naya start (login): logout ke dauraan wale din "missing" na gine jayein.
      // Pehle se chal rahi tracking ka restart (app open) is din ko reset nahi karta.
      if !wasActive || defaults.string(forKey: LAST_RECORDED_DAY_KEY) == nil {
        defaults.set(dayString(Date()), forKey: LAST_RECORDED_DAY_KEY)
      }
      scheduleMissingLocationAlert()
    } else {
      UNUserNotificationCenter.current().removePendingNotificationRequests(
        withIdentifiers: [Alert.missingLocation.identifier])
    }
  }

  // MARK: Events

  // Har nayi location par (module aur AppDelegate dono ke location manager se)
  func onLocation(_ location: CLLocation) {
    if SPOOF_DETECTION_ENABLED && location.sourceInformation?.isSimulatedBySoftware == true {
      print("🚨 Simulated (spoofed) location detected")
      notify(.spoofing)
      return
    }
    let today = dayString(Date())
    lock.lock()
    let changed = defaults.string(forKey: LAST_RECORDED_DAY_KEY) != today
    if changed { defaults.set(today, forKey: LAST_RECORDED_DAY_KEY) }
    lock.unlock()
    // Din me sirf pehli location par reschedule
    if changed { scheduleMissingLocationAlert() }
  }

  // App launch aur permission badalne par (locationManagerDidChangeAuthorization)
  func onAuthorizationChanged(_ status: CLAuthorizationStatus) {
    switch status {
    case .denied, .restricted:
      notify(.trackingDisabled)
    case .authorizedWhenInUse:
      notify(.notAlways)
    default:
      break
    }
  }

  // didFailWithError: permission denied (Location Services band karne par bhi yahi aata hai)
  func onLocationError(_ error: Error) {
    if let clError = error as? CLError, clError.code == .denied {
      notify(.trackingDisabled)
    }
  }

  // MARK: Missing location (pehle se schedule)

  private func scheduleMissingLocationAlert() {
    let center = UNUserNotificationCenter.current()
    let id = Alert.missingLocation.identifier
    guard isTrackingActive, isEnabled,
      let lastDayString = defaults.string(forKey: LAST_RECORDED_DAY_KEY),
      let lastDay = parseDay(lastDayString)
    else {
      center.removePendingNotificationRequests(withIdentifiers: [id])
      return
    }

    // Aakhri location wala din + 2 din, subah 9 baje (beech ka poora din bina location ke)
    let calendar = Calendar.current
    guard let fireDay = calendar.date(byAdding: .day, value: 2, to: lastDay) else { return }
    var components = calendar.dateComponents([.year, .month, .day], from: fireDay)
    components.hour = MISSING_ALERT_HOUR
    components.minute = 0

    let content = UNMutableNotificationContent()
    content.title = Alert.missingLocation.title
    content.body = Alert.missingLocation.body
    content.sound = .default
    content.userInfo = ["type": "LOCATION_ALERT", "alert": Alert.missingLocation.rawValue]

    let trigger = UNCalendarNotificationTrigger(dateMatching: components, repeats: false)
    // Same identifier = purani scheduled notification replace ho jaati hai
    let request = UNNotificationRequest(identifier: id, content: content, trigger: trigger)
    center.add(request) { error in
      if let error = error {
        print("❌ Missing location alert schedule failed: \(error.localizedDescription)")
      } else {
        print("🔔 Missing location alert scheduled for \(components)")
      }
    }
  }

  // MARK: Notification

  private func notify(_ alert: Alert) {
    guard isTrackingActive, isEnabled else { return }

    lock.lock()
    let now = Date().timeIntervalSince1970
    let key = LAST_SENT_PREFIX + alert.rawValue
    let lastSent = defaults.double(forKey: key)
    if alert.cooldown > 0 && now - lastSent < alert.cooldown {
      lock.unlock()
      return
    }
    defaults.set(now, forKey: key)
    lock.unlock()

    let content = UNMutableNotificationContent()
    content.title = alert.title
    content.body = alert.body
    content.sound = .default
    content.userInfo = ["type": "LOCATION_ALERT", "alert": alert.rawValue]

    // trigger nil = turant
    let request = UNNotificationRequest(identifier: alert.identifier, content: content, trigger: nil)
    UNUserNotificationCenter.current().add(request) { [weak self] error in
      if let error = error {
        print("❌ Location alert \(alert.rawValue) failed: \(error.localizedDescription)")
      } else {
        print("🔔 Location alert sent: \(alert.rawValue)")
        self?.appendToInboxLog(alert, timestamp: now)
      }
    }
  }

  // MARK: Notifications list (inbox)
  // Bheji gayi alerts yahan jama hoti hain. App khulne par JS inhe le kar POST notifications/v1 se
  // backend ki Notifications list me daal deta hai.

  private let INBOX_LOG_KEY = "LocationAlerts_inboxLog"
  private let INBOX_LOG_MAX = 50
  private let MISSING_LOGGED_FOR_KEY = "LocationAlerts_missingLoggedFor"

  private func notificationKey(_ alert: Alert) -> String {
    switch alert {
    case .trackingDisabled: return "LOCATION_TRACKING_DISABLED"
    case .notAlways: return "LOCATION_NOT_SET_TO_ALWAYS"
    case .missingLocation: return "LOCATION_MISSING"
    case .spoofing: return "LOCATION_SPOOFING"
    }
  }

  private func appendToInboxLog(_ alert: Alert, timestamp: TimeInterval) {
    lock.lock()
    defer { lock.unlock() }
    var log = defaults.array(forKey: INBOX_LOG_KEY) as? [[String: Any]] ?? []
    log.append([
      "notificationKey": notificationKey(alert),
      "title": alert.title,
      "description": alert.body,
      "timestamp": timestamp * 1000,
    ])
    if log.count > INBOX_LOG_MAX { log = Array(log.suffix(INBOX_LOG_MAX)) }
    defaults.set(log, forKey: INBOX_LOG_KEY)
  }

  // JS ke liye: jama alerts lautao aur log khaali karo. "Missing location" pehle se schedule hoti hai
  // (uske chalne par code nahi chalta), isliye yahan dekhte hain ki wo ab tak dikh chuki hogi ya nahi.
  func consumeInboxLog() -> [[String: Any]] {
    if isTrackingActive, isEnabled,
      let lastDayString = defaults.string(forKey: LAST_RECORDED_DAY_KEY),
      let lastDay = parseDay(lastDayString),
      defaults.string(forKey: MISSING_LOGGED_FOR_KEY) != lastDayString
    {
      let calendar = Calendar.current
      if let fireDay = calendar.date(byAdding: .day, value: 2, to: lastDay),
        let fireDate = calendar.date(
          bySettingHour: MISSING_ALERT_HOUR, minute: 0, second: 0, of: fireDay),
        fireDate <= Date()
      {
        appendToInboxLog(.missingLocation, timestamp: fireDate.timeIntervalSince1970)
        defaults.set(lastDayString, forKey: MISSING_LOGGED_FOR_KEY)
      }
    }

    lock.lock()
    defer { lock.unlock() }
    let log = defaults.array(forKey: INBOX_LOG_KEY) as? [[String: Any]] ?? []
    defaults.removeObject(forKey: INBOX_LOG_KEY)
    return log
  }

  // MARK: Helpers

  // Har call par naya formatter: alag threads (main + location queue) se safe
  private func makeDayFormatter() -> DateFormatter {
    let formatter = DateFormatter()
    formatter.calendar = Calendar(identifier: .gregorian)
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.timeZone = TimeZone.current
    formatter.dateFormat = "yyyy-MM-dd"
    return formatter
  }

  private func dayString(_ date: Date) -> String {
    makeDayFormatter().string(from: date)
  }

  private func parseDay(_ value: String) -> Date? {
    makeDayFormatter().date(from: value)
  }
}
