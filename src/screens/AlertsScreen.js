import React, { useCallback, useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  FlatList,
  RefreshControl,
  ActivityIndicator,
} from "react-native";
import LinearGradient from "react-native-linear-gradient";
import { SafeAreaView } from "react-native-safe-area-context";
import Ionicons from "react-native-vector-icons/Ionicons";
import colors from "../theme/colors";
import { connect } from "react-redux";
import { GET_NOTIFICATION, MARK_NOTIFICATIONS_READ } from '../redux/actions/action-creator';
import { useFocusEffect } from "@react-navigation/native";
import { CustomToast } from "../helpers/CommonHelpers";

// Backend category (GET notifications -> category). Purani notifications me category null
// aati hai, wo "General" (SYSTEM) me dikhti hain.
const CATEGORIES = {
  LOCATION: { label: 'Location', icon: 'location-outline', color: '#FF9500' },
  TRIPS: { label: 'Trips', icon: 'airplane-outline', color: '#007AFF' },
  THRESHOLD_ALERTS: { label: 'Threshold', icon: 'warning-outline', color: '#FF3B30' },
  DATA: { label: 'Data', icon: 'analytics-outline', color: '#5856D6' },
  RESIDENCY_RECORDS: { label: 'Records', icon: 'document-text-outline', color: '#34C759' },
  SYSTEM: { label: 'General', icon: 'notifications-outline', color: '#8E8E93' },
};
const FILTERS = ['ALL', ...Object.keys(CATEGORIES)];

const getCategory = (item) => {
  const key = String(item?.category || '').toUpperCase();
  return CATEGORIES[key] ? key : 'SYSTEM';
};

// Notification tap par kaunsi screen khule
const CATEGORY_ROUTES = {
  LOCATION: { name: 'Calendar' },
  TRIPS: { name: 'Calendar' },
  THRESHOLD_ALERTS: { name: 'Dashboard', params: { screen: 'Home' } },
  DATA: { name: 'Settings', params: { screen: 'ComplianceScore', initial: false } },
  RESIDENCY_RECORDS: { name: 'Settings', params: { screen: 'ResidencyHistory', initial: false } },
};

const formatTime = (date) => {
  const time = new Date(date).getTime();
  if (!Number.isFinite(time)) return '';
  const diffMin = Math.floor((Date.now() - time) / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin} min ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} hour${diffHours > 1 ? 's' : ''} ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays} days ago`;
  return new Date(time).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

const AlertsScreen = ({ navigation, GET_NOTIFICATION, MARK_NOTIFICATIONS_READ, notifications }) => {
  const [filter, setFilter] = useState('ALL');
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (isPull = false) => {
    if (isPull) setRefreshing(true);
    else setLoading(true);
    try {
      await GET_NOTIFICATION();
    } catch (e) {
      if (isPull) CustomToast.show('Unable to load notifications');
    } finally {
      setRefreshing(false);
      setLoading(false);
    }
  }, [GET_NOTIFICATION]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const sorted = useMemo(
    () =>
      [...(Array.isArray(notifications) ? notifications : [])].sort(
        (a, b) => new Date(b?.createdAt) - new Date(a?.createdAt)
      ),
    [notifications]
  );

  const unreadByCategory = useMemo(() => {
    const counts = { ALL: 0 };
    sorted.forEach((n) => {
      if (n?.isRead) return;
      counts.ALL += 1;
      const key = getCategory(n);
      counts[key] = (counts[key] || 0) + 1;
    });
    return counts;
  }, [sorted]);

  const visible = useMemo(
    () => (filter === 'ALL' ? sorted : sorted.filter((n) => getCategory(n) === filter)),
    [sorted, filter]
  );

  const markRead = (ids) =>
    MARK_NOTIFICATIONS_READ(ids).catch(() => CustomToast.show('Unable to mark as read'));

  const onPressItem = (item) => {
    if (!item?.isRead) markRead([item.id]);
    const route = CATEGORY_ROUTES[getCategory(item)];
    if (route) navigation.navigate(route.name, route.params);
  };

  const markAllRead = () => {
    const ids = visible.filter((n) => !n?.isRead).map((n) => n.id);
    if (ids.length) markRead(ids);
  };

  const renderItem = ({ item }) => {
    const categoryKey = getCategory(item);
    const category = CATEGORIES[categoryKey];
    const unread = !item?.isRead;
    return (
      <TouchableOpacity
        activeOpacity={0.8}
        onPress={() => onPressItem(item)}
        style={[styles.card, unread && styles.cardUnread]}
      >
        <View style={styles.row}>
          <View style={styles.rowLeft}>
            <View style={[styles.iconWrap, { backgroundColor: `${category.color}1A` }]}>
              <Ionicons name={category.icon} size={18} color={category.color} />
            </View>
            <Text style={[styles.cardTitle, unread && styles.cardTitleUnread]} numberOfLines={2}>
              {item?.title}
            </Text>
          </View>
          {unread && <View style={styles.unreadDot} />}
        </View>

        {!!item?.description && item.description !== item.title && (
          <Text style={styles.desc}>{item.description}</Text>
        )}

        <View style={styles.footer}>
          <View style={[styles.badge, { backgroundColor: `${category.color}1A` }]}>
            <Text style={[styles.badgeText, { color: category.color }]}>{category.label}</Text>
          </View>
          <Text style={styles.time}>{formatTime(item?.createdAt)}</Text>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <LinearGradient
      colors={['#9ab1fa', '#ffffff']}
      start={{ x: 1, y: 0 }}
      end={{ x: 0.8, y: 0.4 }}
      locations={[0.05, 0.55]}
      style={styles.container}
    >
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>Alerts & Notifications</Text>
          {visible.some((n) => !n?.isRead) && (
            <TouchableOpacity style={styles.markAll} onPress={markAllRead}>
              <Text style={styles.markAllText}>Mark all read</Text>
            </TouchableOpacity>
          )}
        </View>

        <View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chips}
          >
            {FILTERS.map((key) => {
              const active = filter === key;
              const count = unreadByCategory[key] || 0;
              return (
                <TouchableOpacity
                  key={key}
                  onPress={() => setFilter(key)}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {key === 'ALL' ? 'All' : CATEGORIES[key].label}
                  </Text>
                  {count > 0 && (
                    <View style={[styles.chipCount, active && styles.chipCountActive]}>
                      <Text style={[styles.chipCountText, active && { color: colors.primary }]}>
                        {count}
                      </Text>
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        <FlatList
          data={visible}
          keyExtractor={(item) => `notification-${item?.id}`}
          renderItem={renderItem}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingTop: 4, paddingBottom: 60, flexGrow: 1 }}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />
          }
          ListEmptyComponent={
            loading ? (
              <ActivityIndicator style={{ marginTop: 40 }} color={colors.primary} />
            ) : (
              <View style={styles.empty}>
                <Ionicons name="notifications-off-outline" size={40} color="#bbb" />
                <Text style={styles.emptyText}>No notifications yet</Text>
              </View>
            )
          }
        />
      </SafeAreaView>
    </LinearGradient>
  );
};


function mapStateToProps(state) {
  return {
    notifications: state.common.notifications,
  };
}

const mapDispatchToProps = {
  GET_NOTIFICATION,
  MARK_NOTIFICATIONS_READ,
};

export default connect(mapStateToProps, mapDispatchToProps)(AlertsScreen);

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    height: 60,
    justifyContent: "center",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: "#eee",
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: "600",
    color: "#000",
  },
  markAll: {
    position: 'absolute',
    right: 15,
    paddingVertical: 6,
  },
  markAllText: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.primary,
  },
  chips: {
    paddingHorizontal: 15,
    paddingVertical: 10,
    gap: 8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 18,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e5e5e5',
  },
  chipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '500',
    color: '#333',
  },
  chipTextActive: {
    color: '#fff',
  },
  chipCount: {
    marginLeft: 6,
    minWidth: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    backgroundColor: colors.primary,
    alignItems: 'center',
  },
  chipCountActive: {
    backgroundColor: '#fff',
  },
  chipCountText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#fff',
  },
  card: {
    backgroundColor: "#fff",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#eee",
    marginHorizontal: 15,
    marginBottom: 12,
    padding: 15,
    shadowColor: "#000",
    shadowOpacity: 0.05,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 4,
    elevation: 1,
  },
  cardUnread: {
    borderColor: 'rgba(0,122,255,0.25)',
    backgroundColor: '#F7FAFF',
  },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  rowLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
  },
  iconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: "500",
    color: "#000",
    flexShrink: 1,
  },
  cardTitleUnread: {
    fontWeight: '700',
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#007AFF',
    marginLeft: 8,
  },
  desc: {
    fontSize: 13,
    color: "#555",
    marginTop: 8,
    lineHeight: 18,
  },
  footer: {
    marginTop: 10,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  time: {
    fontSize: 12,
    color: "#999",
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 12,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: "600",
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 80,
    gap: 10,
  },
  emptyText: {
    fontSize: 14,
    color: '#999',
  },
});
