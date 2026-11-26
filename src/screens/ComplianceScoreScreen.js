import React, { useCallback, useState } from "react";
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    RefreshControl,
    ActivityIndicator,
    TouchableOpacity,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import LinearGradient from "react-native-linear-gradient";
import Ionicons from "react-native-vector-icons/Ionicons";
import Svg, { Circle } from "react-native-svg";
import { useDispatch } from "react-redux";
import { useFocusEffect } from "@react-navigation/native";
import Header from "../components/Header";
// Feature gate abhi off hai; zarurat par ye imports uncomment karo
// import FeatureGateWrapper from "../components/FeatureGateWrapper";
// import { FEATURES } from "../config/featureAccess";
import colors from "../theme/colors";
import { GET_COMPLIANCE_SCORE_V3 } from "../redux/actions/action-creator";

/* ---------------- HELPERS ---------------- */

const SECTION_COLORS = {
    core: "#28a0dd",
    starting: "#7C5CFC",
    alert: "#F59E0B",
};

const pct = (value, max) => {
    const v = Number(value) || 0;
    const m = Number(max) || 0;
    if (m <= 0) return 0;
    return Math.max(0, Math.min(100, (v / m) * 100));
};

// Score band shown under the ring
const getStatus = (percent) => {
    if (percent >= 80) return { label: "Excellent", color: colors.success, icon: "shield-checkmark" };
    if (percent >= 60) return { label: "Good", color: "#22A06B", icon: "shield-checkmark-outline" };
    if (percent >= 40) return { label: "Fair", color: "#F59E0B", icon: "alert-circle-outline" };
    return { label: "Needs Attention", color: colors.danger, icon: "warning-outline" };
};

/* ---------------- SMALL COMPONENTS ---------------- */

const ScoreRing = ({ score, max, size = 180, stroke = 16, color }) => {
    const radius = (size - stroke) / 2;
    const circumference = 2 * Math.PI * radius;
    const progress = pct(score, max) / 100;

    return (
        <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
            <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
                <Circle
                    cx={size / 2}
                    cy={size / 2}
                    r={radius}
                    stroke="#EEF2F7"
                    strokeWidth={stroke}
                    fill="none"
                />
                <Circle
                    cx={size / 2}
                    cy={size / 2}
                    r={radius}
                    stroke={color}
                    strokeWidth={stroke}
                    fill="none"
                    strokeLinecap="round"
                    strokeDasharray={`${circumference} ${circumference}`}
                    strokeDashoffset={circumference * (1 - progress)}
                    // Start the arc at 12 o'clock
                    transform={`rotate(-90 ${size / 2} ${size / 2})`}
                />
            </Svg>
            <Text style={styles.ringScore}>{score}</Text>
            <Text style={styles.ringMax}>out of {max}</Text>
        </View>
    );
};

const ProgressBar = ({ percent, color, height = 8 }) => (
    <View style={[styles.barTrack, { height, borderRadius: height / 2 }]}>
        <View
            style={{
                width: `${percent}%`,
                height,
                borderRadius: height / 2,
                backgroundColor: color,
            }}
        />
    </View>
);

const StatPill = ({ label, value, color }) => (
    <View style={styles.statPill}>
        <Text style={[styles.statValue, color && { color }]}>{value}</Text>
        <Text style={styles.statLabel}>{label}</Text>
    </View>
);

const SectionCard = ({ icon, color, title, subtitle, score, maxScore, children }) => {
    const percent = pct(score, maxScore);
    return (
        <View style={styles.card}>
            <View style={styles.sectionHeader}>
                <View style={[styles.iconBadge, { backgroundColor: `${color}1A` }]}>
                    <Ionicons name={icon} size={20} color={color} />
                </View>
                <View style={{ flex: 1 }}>
                    <Text style={styles.sectionTitle}>{title}</Text>
                    {!!subtitle && <Text style={styles.sectionSubtitle}>{subtitle}</Text>}
                </View>
                <View style={{ alignItems: "flex-end" }}>
                    <Text style={[styles.sectionScore, { color }]}>
                        {score}
                        <Text style={styles.sectionMax}>/{maxScore}</Text>
                    </Text>
                    <Text style={styles.sectionPercent}>{Math.round(percent)}%</Text>
                </View>
            </View>
            <ProgressBar percent={percent} color={color} />
            {children}
        </View>
    );
};

/* ---------------- MAIN ---------------- */

const ComplianceScoreScreen = () => {
    const dispatch = useDispatch();
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState(null);

    const fetchScore = useCallback(async (isRefresh = false) => {
        if (isRefresh) setRefreshing(true);
        setError(null);
        try {
            const result = await dispatch(GET_COMPLIANCE_SCORE_V3());
            setData(result);
        } catch (e) {
            setError(e?.message || "Unable to load compliance score");
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, [dispatch]);

    // Reload whenever the screen comes into focus (records may have changed)
    useFocusEffect(
        useCallback(() => {
            fetchScore();
        }, [fetchScore])
    );

    const breakdown = data?.breakdown || {};
    const core = breakdown.coreResidency || {};
    const starting = breakdown.startingLocations || {};
    const alerts = breakdown.alertLocations || {};
    const categories = core.categories || [];

    const totalScore = Number(data?.complianceScore) || 0;
    const totalMax = Number(data?.maxScore) || 780;
    const totalPercent = pct(totalScore, totalMax);
    const status = getStatus(totalPercent);

    const completedCategories = categories.filter((c) => c.completed).length;
    // Categories that can still earn points
    const pendingPoints = categories
        .filter((c) => !c.completed && Number(c.points) > 0)
        .reduce((sum, c) => sum + Number(c.points), 0);

    const renderContent = () => {
        if (loading && !data) {
            return (
                <View style={styles.centerBox}>
                    <ActivityIndicator size="large" color={colors.primary} />
                    <Text style={styles.mutedText}>Calculating your score…</Text>
                </View>
            );
        }

        if (error && !data) {
            return (
                <View style={styles.centerBox}>
                    <Ionicons name="cloud-offline-outline" size={48} color={colors.muted} />
                    <Text style={styles.mutedText}>{error}</Text>
                    <TouchableOpacity style={styles.retryBtn} onPress={() => { setLoading(true); fetchScore(); }}>
                        <Text style={styles.retryText}>Try Again</Text>
                    </TouchableOpacity>
                </View>
            );
        }

        // Feature gate abhi off hai. Wapas lagane ke liye <> ... </> ko is wrapper se replace karo:
        // <FeatureGateWrapper feature={FEATURES.COMPLIANCE_SCORE} featureName="Compliance Score"> ... </FeatureGateWrapper>
        return (
            <>
                {/* ---------- HERO ---------- */}
                <View style={[styles.card, styles.heroCard]}>
                    <ScoreRing score={totalScore} max={totalMax} color={status.color} />

                    <View style={[styles.statusChip, { backgroundColor: `${status.color}1A` }]}>
                        <Ionicons name={status.icon} size={16} color={status.color} />
                        <Text style={[styles.statusText, { color: status.color }]}>
                            {status.label} · {Math.round(totalPercent)}%
                        </Text>
                    </View>

                    {/* Contribution of each section to the total */}
                    <View style={styles.stackBar}>
                        {[
                            { v: core.score, c: SECTION_COLORS.core },
                            { v: starting.score, c: SECTION_COLORS.starting },
                            { v: alerts.score, c: SECTION_COLORS.alert },
                        ].map((s, i) => (
                            <View
                                key={i}
                                style={{ width: `${pct(s.v, totalMax)}%`, backgroundColor: s.c, height: "100%" }}
                            />
                        ))}
                    </View>

                    <View style={styles.legendRow}>
                        {[
                            { label: "Core", v: core.score, c: SECTION_COLORS.core },
                            { label: "Starting", v: starting.score, c: SECTION_COLORS.starting },
                            { label: "Alerts", v: alerts.score, c: SECTION_COLORS.alert },
                        ].map((s) => (
                            <View key={s.label} style={styles.legendItem}>
                                <View style={[styles.legendDot, { backgroundColor: s.c }]} />
                                <Text style={styles.legendText}>
                                    {s.label} <Text style={styles.legendValue}>{s.v ?? 0}</Text>
                                </Text>
                            </View>
                        ))}
                    </View>
                </View>

                 {/* ---------- CORE RESIDENCY ---------- */}
                <SectionCard
                    icon="document-text-outline"
                    color={SECTION_COLORS.core}
                    title="Core Residency Records"
                    subtitle={`${completedCategories} of ${categories.length} completed`}
                    score={core.score ?? 0}
                    maxScore={core.maxScore ?? 50}
                >
                    {pendingPoints > 0 && (
                        <View style={styles.tipBox}>
                            <Ionicons name="bulb-outline" size={16} color={SECTION_COLORS.core} />
                            <Text style={styles.tipText}>
                                Complete the remaining records to earn up to {pendingPoints} more points.
                            </Text>
                        </View>
                    )}

                    <View style={{ marginTop: 6 }}>
                        {categories.map((cat, idx) => {
                            const scored = Number(cat.points) > 0;
                            return (
                                <View
                                    key={cat.categoryId ?? idx}
                                    style={[styles.catRow, idx === categories.length - 1 && { borderBottomWidth: 0 }]}
                                >
                                    <Ionicons
                                        name={cat.completed ? "checkmark-circle" : "ellipse-outline"}
                                        size={22}
                                        color={cat.completed ? colors.success : "#C4CAD4"}
                                    />
                                    <Text style={[styles.catName, !cat.completed && { color: colors.muted }]}>
                                        {cat.category}
                                    </Text>
                                    {scored ? (
                                        <Text
                                            style={[
                                                styles.catPoints,
                                                { color: cat.completed ? colors.success : colors.muted },
                                            ]}
                                        >
                                            {cat.earnedPoints ?? 0}/{cat.points} pts
                                        </Text>
                                    ) : (
                                        <View style={styles.zeroTag}>
                                            <Text style={styles.zeroTagText}>0 pts</Text>
                                        </View>
                                    )}
                                </View>
                            );
                        })}
                    </View>
                </SectionCard>

                 {/* ---------- STARTING LOCATIONS ---------- */}
                <SectionCard
                    icon="location-outline"
                    color={SECTION_COLORS.starting}
                    title="Starting Location Records"
                    subtitle="1 point for each complete record"
                    score={starting.score ?? 0}
                    maxScore={starting.maxScore ?? 365}
                >
                    <View style={styles.statRow}>
                        <StatPill label="Total" value={starting.totalRecords ?? 0} />
                        <StatPill label="Complete" value={starting.completedRecords ?? 0} color={colors.success} />
                        <StatPill
                            label="Incomplete"
                            value={starting.incompleteRecords ?? 0}
                            color={starting.incompleteRecords ? colors.danger : undefined}
                        />
                    </View>
                    {!!starting.incompleteRecords && (
                        <View style={[styles.tipBox, { backgroundColor: "#FEF2F2" }]}>
                            <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
                            <Text style={styles.tipText}>
                                {starting.incompleteRecords} record{starting.incompleteRecords !== 1 ? "s" : ""} need
                                details. Fix them from the Calendar to raise your score.
                            </Text>
                        </View>
                    )}
                </SectionCard>

                 {/* ---------- ALERT LOCATIONS ---------- */}
                <SectionCard
                    icon="notifications-outline"
                    color={SECTION_COLORS.alert}
                    title="Alert Location Records"
                    subtitle="1 point for each day with all alerts complete"
                    score={alerts.score ?? 0}
                    maxScore={alerts.maxScore ?? 365}
                >
                    <View style={styles.statRow}>
                        <StatPill label="Records" value={alerts.totalRecords ?? 0} />
                        <StatPill label="Complete" value={alerts.completedRecords ?? 0} color={colors.success} />
                        <StatPill
                            label="Incomplete"
                            value={alerts.incompleteRecords ?? 0}
                            color={alerts.incompleteRecords ? colors.danger : undefined}
                        />
                        <StatPill label="Days" value={alerts.totalDays ?? 0} color={SECTION_COLORS.alert} />
                    </View>
                </SectionCard>

                {/* ---------- HOW IT WORKS ---------- */}
                <View style={styles.card}>
                    <View style={styles.sectionHeader}>
                        <View style={[styles.iconBadge, { backgroundColor: "#EEF2F7" }]}>
                            <Ionicons name="information-circle-outline" size={20} color={colors.text} />
                        </View>
                        <Text style={[styles.sectionTitle, { flex: 1 }]}>How your score works</Text>
                    </View>
                    {[
                        { c: SECTION_COLORS.core, t: "Core residency records", p: `up to ${core.maxScore ?? 50} pts` },
                        { c: SECTION_COLORS.starting, t: "Starting location records — 1 pt per complete record", p: `up to ${starting.maxScore ?? 365} pts` },
                        { c: SECTION_COLORS.alert, t: "Alert location records — 1 pt per fully complete day", p: `up to ${alerts.maxScore ?? 365} pts` },
                    ].map((r) => (
                        <View key={r.t} style={styles.howRow}>
                            <View style={[styles.legendDot, { backgroundColor: r.c, marginTop: 5 }]} />
                            <Text style={styles.howText}>{r.t}</Text>
                            <Text style={styles.howPts}>{r.p}</Text>
                        </View>
                    ))}
                    <View style={[styles.howRow, styles.howTotal]}>
                        <Text style={[styles.howText, { fontWeight: "700", color: colors.text }]}>Maximum score</Text>
                        <Text style={[styles.howPts, { color: colors.text, fontWeight: "700" }]}>{totalMax} pts</Text>
                    </View>
                </View>
            </>
        );
    };

    return (
        <LinearGradient
            colors={["#9ab1fa", "#ffffff"]}
            start={{ x: 1, y: 0 }}
            end={{ x: 0.8, y: 0.4 }}
            locations={[0.05, 0.55]}
            style={{ flex: 1 }}
        >
            <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1 }}>
                <Header title="Compliance Score" showBack />
                <ScrollView
                    showsVerticalScrollIndicator={false}
                    contentContainerStyle={{ paddingBottom: 40, flexGrow: 1 }}
                    refreshControl={
                        <RefreshControl
                            refreshing={refreshing}
                            onRefresh={() => fetchScore(true)}
                            tintColor={colors.primary}
                            colors={[colors.primary]}
                        />
                    }
                >
                    {renderContent()}
                </ScrollView>
            </SafeAreaView>
        </LinearGradient>
    );
};

export default ComplianceScoreScreen;

/* ---------------- STYLES ---------------- */

const styles = StyleSheet.create({
    card: {
        backgroundColor: "#fff",
        borderRadius: 16,
        marginHorizontal: 16,
        marginTop: 14,
        padding: 16,
        shadowColor: "#1F2937",
        shadowOpacity: 0.06,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 4 },
        elevation: 2,
    },
    heroCard: {
        alignItems: "center",
        paddingVertical: 22,
    },
    ringScore: {
        fontSize: 44,
        fontWeight: "800",
        color: colors.text,
    },
    ringMax: {
        fontSize: 13,
        color: colors.muted,
        marginTop: -2,
    },
    statusChip: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: 14,
        paddingVertical: 6,
        borderRadius: 20,
        marginTop: 14,
    },
    statusText: {
        fontSize: 13,
        fontWeight: "700",
    },
    stackBar: {
        flexDirection: "row",
        width: "100%",
        height: 10,
        borderRadius: 5,
        backgroundColor: "#EEF2F7",
        overflow: "hidden",
        marginTop: 18,
    },
    legendRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        width: "100%",
        marginTop: 10,
    },
    legendItem: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
    },
    legendDot: {
        width: 10,
        height: 10,
        borderRadius: 5,
    },
    legendText: {
        fontSize: 12,
        color: colors.muted,
    },
    legendValue: {
        color: colors.text,
        fontWeight: "700",
    },
    sectionHeader: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        marginBottom: 12,
    },
    iconBadge: {
        width: 38,
        height: 38,
        borderRadius: 12,
        alignItems: "center",
        justifyContent: "center",
    },
    sectionTitle: {
        fontSize: 15,
        fontWeight: "700",
        color: colors.text,
    },
    sectionSubtitle: {
        fontSize: 12,
        color: colors.muted,
        marginTop: 2,
    },
    sectionScore: {
        fontSize: 20,
        fontWeight: "800",
    },
    sectionMax: {
        fontSize: 13,
        fontWeight: "600",
        color: colors.muted,
    },
    sectionPercent: {
        fontSize: 11,
        color: colors.muted,
    },
    barTrack: {
        width: "100%",
        backgroundColor: "#EEF2F7",
        overflow: "hidden",
    },
    tipBox: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: 8,
        backgroundColor: "#EAF6FC",
        borderRadius: 10,
        padding: 10,
        marginTop: 12,
    },
    tipText: {
        flex: 1,
        fontSize: 12,
        color: colors.text,
        lineHeight: 17,
    },
    catRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingVertical: 11,
        borderBottomWidth: 1,
        borderBottomColor: "#F2F4F7",
    },
    catName: {
        flex: 1,
        fontSize: 14,
        color: colors.text,
        fontWeight: "500",
    },
    catPoints: {
        fontSize: 13,
        fontWeight: "700",
    },
    zeroTag: {
        backgroundColor: "#F2F4F7",
        borderRadius: 8,
        paddingHorizontal: 8,
        paddingVertical: 3,
    },
    zeroTagText: {
        fontSize: 11,
        color: colors.muted,
        fontWeight: "600",
    },
    statRow: {
        flexDirection: "row",
        gap: 8,
        marginTop: 14,
    },
    statPill: {
        flex: 1,
        backgroundColor: "#F7F9FC",
        borderRadius: 12,
        paddingVertical: 10,
        alignItems: "center",
    },
    statValue: {
        fontSize: 18,
        fontWeight: "800",
        color: colors.text,
    },
    statLabel: {
        fontSize: 11,
        color: colors.muted,
        marginTop: 2,
    },
    howRow: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: 10,
        paddingVertical: 7,
    },
    howText: {
        flex: 1,
        fontSize: 13,
        color: colors.muted,
        lineHeight: 18,
    },
    howPts: {
        fontSize: 12,
        color: colors.muted,
        fontWeight: "600",
    },
    howTotal: {
        borderTopWidth: 1,
        borderTopColor: "#F2F4F7",
        marginTop: 4,
        paddingTop: 10,
    },
    centerBox: {
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        paddingTop: 120,
        gap: 12,
        paddingHorizontal: 32,
    },
    mutedText: {
        fontSize: 14,
        color: colors.muted,
        textAlign: "center",
    },
    retryBtn: {
        backgroundColor: colors.primary,
        paddingHorizontal: 24,
        paddingVertical: 10,
        borderRadius: 20,
        marginTop: 4,
    },
    retryText: {
        color: "#fff",
        fontWeight: "700",
    },
});
