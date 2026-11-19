import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { View, Text, FlatList, StyleSheet, TouchableOpacity } from 'react-native';
import dayjs from 'dayjs';
import Header from '../components/Header';
import LinearGradient from 'react-native-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GET_STATE_WISE_TRIPS } from '../redux/actions/action-creator';
import axiosinstance from '../axios/axiosinstance';
import { connect } from 'react-redux';
import Ionicons from "react-native-vector-icons/Ionicons";


export const result = [
    {
        "id": 258,
        "type": {
            "id": 3,
            "name": "Stopover for work",
            "isActive": true,
            "createdAt": "2025-12-03T15:12:40.079Z"
        },
        "mode": {
            "id": 1,
            "name": "Flight",
            "isActive": true,
            "createdAt": "2025-11-25T14:15:41.845Z"
        },
        "typeName": "Stopover for work",
        "modeName": "Flight",
        "originCity": "New Delhi",
        "destinationCity": "Noida",
        "destinationState": "Uttar Pradesh",
        "originState": "Delhi",
        "startDate": "2026-01-13T16:18:55.000Z",
        "endDate": "2026-01-13T17:09:38.000Z",
        "daysSpent": 2,
        "impactLevel": "Low Impact",
        "residencyRisk": "Low Risk",
        "attachments": [],
        "status": "completed",
        "createdAt": "2026-01-13T17:09:39.531Z"
    },
    {
        "id": 248,
        "type": {
            "id": 6,
            "name": "Default",
            "isActive": true,
            "createdAt": "2025-12-13T17:04:50.804Z"
        },
        "mode": {
            "id": 2,
            "name": "Default",
            "isActive": true,
            "createdAt": "2025-12-17T14:15:41.845Z"
        },
        "typeName": "Default",
        "modeName": "Default",
        "originCity": "Ghaziabad",
        "destinationCity": "Ghaziabad",
        "destinationState": "Uttar Pradesh",
        "originState": "Uttar Pradesh",
        "startDate": "2026-01-11T03:22:37.000Z",
        "endDate": "2026-01-13T06:15:57.000Z",
        "daysSpent": 4,
        "impactLevel": "Low Impact",
        "residencyRisk": "Low Risk",
        "attachments": [],
        "status": "completed",
        "createdAt": "2026-01-13T06:15:58.425Z"
    },
    {
        "id": 174,
        "type": {
            "id": 1,
            "name": "Business",
            "isActive": true,
            "createdAt": "2025-11-25T14:15:51.372Z"
        },
        "mode": {
            "id": 1,
            "name": "Flight",
            "isActive": true,
            "createdAt": "2025-11-25T14:15:41.845Z"
        },
        "typeName": "Business",
        "modeName": "Flight",
        "originCity": "Noida",
        "destinationCity": "Agra",
        "destinationState": "Uttar Pradesh",
        "originState": "Uttar Pradesh",
        "startDate": "2025-01-06T09:00:00.000Z",
        "endDate": "2025-01-06T18:00:00.000Z",
        "daysSpent": 2,
        "impactLevel": "Low Impact",
        "residencyRisk": "Low Risk",
        "attachments": [],
        "status": "completed",
        "createdAt": "2026-01-06T06:31:20.281Z"
    },
    {
        "id": 173,
        "type": {
            "id": 1,
            "name": "Business",
            "isActive": true,
            "createdAt": "2025-11-25T14:15:51.372Z"
        },
        "mode": {
            "id": 1,
            "name": "Flight",
            "isActive": true,
            "createdAt": "2025-11-25T14:15:41.845Z"
        },
        "typeName": "Business",
        "modeName": "Flight",
        "originCity": "Noida",
        "destinationCity": "Agra",
        "destinationState": "Uttar Pradesh",
        "originState": "Uttar Pradesh",
        "startDate": "2025-11-20T09:00:00.000Z",
        "endDate": "2025-11-22T18:00:00.000Z",
        "daysSpent": 4,
        "impactLevel": "Low Impact",
        "residencyRisk": "Low Risk",
        "attachments": [],
        "status": "completed",
        "createdAt": "2026-01-06T06:22:23.021Z"
    }
]

const RISK_COLORS = {
    'Low Risk': '#2ecc71',
    'Moderate Risk': '#f1c40f',
    'High Risk': '#dc3c41',
};

const IMPACT_COLORS = {
    'Low Impact': '#2ecc71',
    'Moderate Impact': '#f1c40f',
    'High Impact': '#dc3c41',
};

// Trip type "Traveling Through" aur type of day "Working" ke ids (trip-type / type-of-day APIs)
const TRAVEL_THROUGH_TRIP_TYPE_ID = 9;
const WORKING_DAY_TYPE_ID = 2;

const isTravelThrough = (item) => Number(item?.tripTypeId) === TRAVEL_THROUGH_TRIP_TYPE_ID;

// Metrics screen ke number par click karke aane par kaunse records dikhane hain
const METRIC_FILTERS = {
    daysIn: { title: 'Days In', match: () => true },
    travel: { title: 'Travel Through Days', match: isTravelThrough },
    residency: { title: 'Residency Days', match: (item) => !isTravelThrough(item) },
    working: {
        title: 'Working Days',
        match: (item) =>
            Number(item?.typeOfDayId) === WORKING_DAY_TYPE_ID || item?.typeOfDay?.name === 'Working',
    },
};

const itemTime = (item) => new Date(item?.startDate || item?.date || 0).getTime();

const StateTripsScreen = ({ route, GET_STATE_WISE_TRIPS, navigation, stateWiseTrips }) => {

    console.log('stateWiseTrips', stateWiseTrips);

    const trips = stateWiseTrips ?? [];
    const { state, metric } = route.params;
    const metricFilter = METRIC_FILTERS[metric];

    // trip-days/state API "Traveling Through" trips nahi deti, isliye Metrics se aane par
    // is saal ki wo trips calendar API se laate hain (jo is state me aayi)
    const [travelTrips, setTravelTrips] = useState([]);
    const loadTravelTrips = useCallback(async () => {
        const year = new Date().getFullYear();
        try {
            const res = await axiosinstance.get('dashboard/v2/calendar/week', {
                params: { start: `${year}-01-01`, end: `${year}-12-31` },
            });
            const seen = new Set();
            const list = [];
            Object.values(res?.data?.result || {}).forEach((items) => {
                (Array.isArray(items) ? items : []).forEach((item) => {
                    if (item?.kind !== 'trip' || seen.has(item.id)) return;
                    if (!isTravelThrough(item) || item.destinationState !== state) return;
                    seen.add(item.id);
                    list.push({
                        ...item,
                        daysSpent: item.daysSpent ?? 1,
                        typeName: item.typeName || item.tripType?.name || 'Traveling Through',
                    });
                });
            });
            setTravelTrips(list);
        } catch (e) {
            console.log('loadTravelTrips error', e?.message || e);
        }
    }, [state]);
    console.log('state>>>>>>>', state);





    // Har focus par reload: edit karke wapas aane par updated list dikhe
    useFocusEffect(
        useCallback(() => {
            GET_STATE_WISE_TRIPS({ state: state });
            if (metricFilter) loadTravelTrips();
        }, [state, metricFilter, loadTravelTrips])
    );

    const visibleTrips = useMemo(() => {
        if (!metricFilter) return trips;
        const ids = new Set(trips.map((t) => t.id));
        return [...trips, ...travelTrips.filter((t) => !ids.has(t.id))]
            .filter(metricFilter.match)
            .sort((a, b) => itemTime(b) - itemTime(a));
    }, [trips, travelTrips, metricFilter]);


    const isTripKind = (item) =>
        item?.kind == 'trip' || item?.kind == 'city_change' || item?.kind == 'county_change';

    // Missing/starting day ek calendar date hai → sirf YYYY-MM-DD part ko local date maan ke dikhao
    // (warna UTC midnight device timezone me ek din peeche chala jaata hai). Trip timestamps device timezone me.
    const formatItemDate = (item, dateStr, format) => {
        if (!dateStr) return '';
        if (!isTripKind(item)) {
            return dayjs(String(item?.date || dateStr).split('T')[0]).format(format);
        }
        return dayjs(dateStr).format(format);
    };

    // Pehla record starting day ho to uska destinationState null hota hai
    const stateName = state || trips?.[0]?.destinationState || 'State';

    const totalTrips = visibleTrips?.length;
    const totalDays = visibleTrips?.reduce((sum, i) => sum + (Number(i.daysSpent) || 0), 0);

    const sortedByDate = [...visibleTrips]?.sort(
        (a, b) => new Date(a.startDate) - new Date(b.startDate)
    );

    const summary = {
        totalTrips,
        totalDays,
        firstDate: sortedByDate[0]?.startDate,
        lastDate: sortedByDate[sortedByDate.length - 1]?.endDate,
        risk: result[0]?.residencyRisk,
    };

    // 🔢 Calculations for header
    // const summary = useMemo(() => {
    //     const totalTrips = stateWiseTrips.length;
    //     const totalDays = stateWiseTrips.reduce((sum, i) => sum + i.daysSpent, 0);

    //     const sortedByDate = [...stateWiseTrips].sort(
    //         (a, b) => new Date(a.startDate) - new Date(b.startDate)
    //     );

    //     return {
    //         totalTrips,
    //         totalDays,
    //         firstDate: sortedByDate[0]?.startDate,
    //         lastDate: sortedByDate[sortedByDate.length - 1]?.endDate,
    //         risk: result[0]?.residencyRisk,
    //     };
    // }, [result]);

    return (
        <LinearGradient
            colors={["#9ab1fa", "#ffffff"]}
            start={{ x: 1, y: 0 }}
            end={{ x: 0.8, y: 0.4 }}
            locations={[0.05, 0.55]}
            style={styles.container}
        >
            <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1, backgroundColor: 'none' }}>
                <Header title={'State Wise Trips'} showBack/>

                <View style={styles.container}>
                    <View style={styles.header}>
                        <Text style={styles.stateTitle}>{stateName}</Text>
                        {metricFilter && (
                            <Text style={styles.metricTitle}>{metricFilter.title}</Text>
                        )}

                        <View style={styles.headerRow}>
                            <Text style={styles.headerMeta}>
                                {summary.totalTrips} Trips • {summary.totalDays} Days
                            </Text>

                            {/* <View
                                style={[
                                    styles.riskBadge,
                                    { backgroundColor: RISK_COLORS[summary.risk] + '20' },
                                ]}
                            >
                                <Text
                                    style={[
                                        styles.riskText,
                                        { color: RISK_COLORS[summary.risk] },
                                    ]}
                                >
                                    {summary.risk}
                                </Text>
                            </View> */}
                        </View>

                        {/* <Text style={styles.dateRange}>
                            {dayjs(summary.firstDate).format('DD MMM YYYY')} –{' '}
                            {dayjs(summary.lastDate).format('DD MMM YYYY')}
                        </Text> */}
                    </View>

                    {/* ===== TRIPS LIST ===== */}
                    <FlatList
                        data={visibleTrips}
                        keyExtractor={(item) => item.id.toString()}
                        ListEmptyComponent={
                            <Text style={styles.emptyText}>No records found</Text>
                        }
                        contentContainerStyle={{ padding: 16 }}
                        renderItem={({ item }) => (
                            // <View style={styles.card}>
                            <TouchableOpacity style={styles.cardWrapper}
                                onPress={() => navigation.navigate('DayDetail', item)}>

                                {/* ===== MAIN CARD ROW (UNCHANGED) ===== */}
                                <View style={styles.rowContainer}>
                                    <View
                                        style={[
                                            styles.colorStrip,
                                            { backgroundColor: '#289FDE' },
                                        ]}
                                    />
                                    <View style={styles.card}>
                                        <View style={styles.cardTop}>
                                            {item.kind == 'trip' ?
                                                <Text style={styles.route}>
                                                    {item.originCity} → {item.destinationCity}
                                                </Text> :
                                                <Text style={styles.route}>
                                                    {item.state}
                                                </Text>}

                                            {/* Calendar API wali travel trips me impactLevel nahi aata */}
                                            {!!item.impactLevel && (
                                            <View
                                                style={[
                                                    styles.impactBadge,
                                                    {
                                                        backgroundColor:
                                                            IMPACT_COLORS[item.impactLevel] + '20',
                                                    },
                                                ]}
                                            >
                                                <Text
                                                    style={[
                                                        styles.impactText,
                                                        { color: IMPACT_COLORS[item.impactLevel] },
                                                    ]}
                                                >
                                                    {item.impactLevel}
                                                </Text>
                                            </View>
                                            )}
                                        </View>

                                        <View style={styles.cardFooter}>
                                            <Text style={styles.date}>
                                                {formatItemDate(item, item.startDate, 'DD MMM')} –{' '}
                                                {formatItemDate(item, item.endDate, 'DD MMM YYYY')}
                                            </Text>
                                            <View style={styles.typeRow}>
                                                <Ionicons
                                                    name={
                                                        item.modeName === "Business" ? "briefcase-outline" : "leaf-outline"
                                                    }
                                                    size={15}
                                                    color="#4CAF50"
                                                    style={{ marginRight: 5 }}
                                                />
                                                <Text style={styles.typeText}>{item.creationType}</Text>
                                            </View>
                                        </View>

                                        <View style={styles.cardFooter}>
                                            <Text style={styles.meta}>{item.daysSpent} Days</Text>
                                            <Text style={styles.meta}>
                                                {item.typeName} • {item.kind}
                                            </Text>
                                        </View>
                                    </View>
                                </View>
                            </TouchableOpacity>
                        )}
                    />
                </View>
            </SafeAreaView>
        </LinearGradient>
    );
};



function mapStateToProps(state) {
    return {
        userData: state.auth.userData,
        loginToken: state.auth.loginToken,
        stateWiseTrips: state.common.stateWiseTrips,
    };
}


const mapDispatchToProps = {
    GET_STATE_WISE_TRIPS,
};

export default connect(mapStateToProps, mapDispatchToProps)(StateTripsScreen);

// export default StateTripsScreen;
const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#F7F8FA',
    },

    header: {
        backgroundColor: '#fff',
        padding: 16,
        // borderBottomLeftRadius: 20,
        // borderBottomRightRadius: 20,
        elevation: 2,
        alignItems: 'center',
        justifyContent: 'space-between',
        flexDirection: 'row'
    },

    stateTitle: {
        fontSize: 22,
        fontWeight: '700',

    },

    headerRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginTop: 6,
    },

    headerMeta: {
        color: '#6e6e73',
    },

    metricTitle: {
        fontSize: 14,
        fontWeight: '600',
        color: '#289FDE',
        marginTop: 4,
    },

    emptyText: {
        textAlign: 'center',
        color: '#6e6e73',
        marginTop: 40,
    },

    riskBadge: {
        paddingHorizontal: 12,
        paddingVertical: 4,
        borderRadius: 14,
    },

    riskText: {
        fontSize: 12,
        fontWeight: '600',
    },

    dateRange: {
        marginTop: 6,
        fontSize: 12,
        color: '#8E8E93',
    },

    card: {
        backgroundColor: '#fff',
        // borderRadius: 14,
        padding: 14,
        // paddingHorizontal:26,
        width: '100%',
        // marginBottom: 12,
        elevation: 1,
    },
    cardWrapper: {
        backgroundColor: '#fff',
        borderRadius: 12,
        borderWidth: 1,
        borderColor: '#E6E6E6',
        marginBottom: 12,
        overflow: 'hidden',
    },

    rowContainer: {
        flexDirection: 'row',
    },
    colorStrip: {
        width: 8,
    },

    cardTop: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },

    route: {
        fontSize: 15,
        fontWeight: '600',
    },

    impactBadge: {
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 12,
    },

    impactText: {
        fontSize: 11,
        fontWeight: '600',
    },

    date: {
        marginTop: 6,
        fontSize: 12,
        color: '#8E8E93',
    },

    cardFooter: {
        marginTop: 8,
        flexDirection: 'row',
        justifyContent: 'space-between',
    },

    meta: {
        fontSize: 12,
        color: '#6e6e73',
        fontWeight: '500',
    },
    typeRow: {
        flexDirection: "row",
        alignItems: "center",
    },
    typeText: {
        fontSize: 13,
        color: "#444",
        fontWeight: "500",
    },
});
