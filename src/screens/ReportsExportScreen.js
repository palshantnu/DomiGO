// ============================================================================
// Tax Calculation screen (replaces the old Reports & Exports UI).
// The old implementation is kept commented out at the bottom of this file.
// ============================================================================
import React, { useCallback, useEffect, useState } from "react";
import {
    View,
    Text,
    TouchableOpacity,
    StyleSheet,
    ScrollView,
    TextInput,
    ActivityIndicator,
    Keyboard,
} from "react-native";
import Ionicons from "react-native-vector-icons/Ionicons";
import { Dropdown } from "react-native-element-dropdown";
import Header from "../components/Header";
import colors from "../theme/colors";
import { SafeAreaView } from "react-native-safe-area-context";
import LinearGradient from "react-native-linear-gradient";
import { connect } from "react-redux";
import { CustomToast } from "../helpers/CommonHelpers";
import {
    getTaxProfileService,
    updateTaxProfileService,
    getTaxReportService,
} from "../services/Services";

const CURRENT_YEAR = new Date().getFullYear();
const YEAR_OPTIONS = Array.from({ length: 5 }, (_, i) => {
    const y = String(CURRENT_YEAR - i);
    return { label: y, value: y };
});

// Filing status is locked to "Single" for now. To enable other options later,
// uncomment them below, set FILING_STATUS_LOCKED = false.
const FILING_STATUS_LOCKED = true;
const DEFAULT_FILING_STATUS = "Single";
const FILING_STATUS_OPTIONS = [
    { label: "Single", value: "Single" },
    // { label: "Married Filing Jointly", value: "MarriedFilingJointly" },
    // { label: "Married Filing Separately", value: "MarriedFilingSeparately" },
    // { label: "Head of Household", value: "HeadOfHousehold" },
];

// API responses may be wrapped as { result }, { data } or returned bare
const unwrap = (res) => {
    const body = res?.data;
    return body?.result ?? body?.data ?? body ?? null;
};

const pick = (obj, ...keys) => {
    for (const k of keys) {
        if (obj?.[k] !== undefined && obj?.[k] !== null) return obj[k];
    }
    return undefined;
};

const formatMoney = (v) => {
    const n = Number(v);
    if (v === undefined || v === null || v === "" || Number.isNaN(n)) return "—";
    return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const formatRate = (v) => {
    if (v === undefined || v === null || v === "") return "—";
    const n = Number(v);
    if (Number.isNaN(n)) return String(v);
    // API sends the rate already in percent (4 => 4%)
    return `${parseFloat(n.toFixed(4))}%`;
};

const formatDays = (v) => {
    if (v === undefined || v === null || v === "" || Number(v) === 0) return "—";
    return String(v);
};

const STATUS_STYLES = {
    RESIDENT: { bg: "#DCFCE7", text: "#166534", label: "Resident" },
    NON_RESIDENT: { bg: "#DBEAFE", text: "#1E40AF", label: "Non-resident" },
    NO_INCOME_TAX: { bg: "#F3F4F6", text: "#374151", label: "No income tax" },
    NEEDS_REVIEW: { bg: "#FEF3C7", text: "#92400E", label: "Needs review" },
};

const toTitle = (s) =>
    String(s || "")
        .toLowerCase()
        .split("_")
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(" ");

const getStatusStyle = (status) => {
    const key = String(status || "").toUpperCase().replace(/[\s-]/g, "_");
    return (
        STATUS_STYLES[key] || {
            bg: "#FEF3C7",
            text: "#92400E",
            label: status ? toTitle(key) : "—",
        }
    );
};

// Column widths for the two tables (they scroll horizontally on small screens)
const RES_COLS = { state: 230, daysIn: 64, travel: 64, residency: 84, threshold: 80, status: 112, tax: 84 };
const TAX_COLS = { jurisdiction: 210, level: 70, basis: 110, wages: 120, rate: 70, tax: 90 };

function ReportsExportScreen({ userData }) {
    const [year, setYear] = useState(String(CURRENT_YEAR));

    const [wages, setWages] = useState("");
    const [filingStatus, setFilingStatus] = useState("Single");
    const [hasSavedWages, setHasSavedWages] = useState(false);
    const [profileLoading, setProfileLoading] = useState(false);
    const [saving, setSaving] = useState(false);

    const [report, setReport] = useState(null);
    const [reportLoading, setReportLoading] = useState(false);

    const userLabel = [
        pick(userData, "name", "fullName", "firstName"),
        userData?.email ? `(${userData.email})` : null,
    ]
        .filter(Boolean)
        .join(" ");

    const fetchReport = useCallback(async (y) => {
        setReportLoading(true);
        try {
            const res = await getTaxReportService(y);
            console.log("tax report =>", JSON.stringify(res?.data));
            setReport(unwrap(res));
        } catch (e) {
            console.log("tax report error", e?.response?.data || e);
            setReport(null);
            CustomToast.show(e?.response?.data?.message || "Could not load tax report");
        } finally {
            setReportLoading(false);
        }
    }, []);

    const fetchProfile = useCallback(async (y) => {
        setProfileLoading(true);
        setReport(null);
        try {
            const res = await getTaxProfileService(y);
            console.log("tax profile =>", JSON.stringify(res?.data));
            const profile = unwrap(res);
            const savedWages = pick(profile, "totalWages", "wages");
            const savedStatus = pick(profile, "filingStatus");

            if (savedWages !== undefined && savedWages !== "" && Number(savedWages) > 0) {
                setWages(String(savedWages));
                setFilingStatus(FILING_STATUS_LOCKED ? DEFAULT_FILING_STATUS : savedStatus || DEFAULT_FILING_STATUS);
                setHasSavedWages(true);
                fetchReport(y);
            } else {
                setWages("");
                setFilingStatus(FILING_STATUS_LOCKED ? DEFAULT_FILING_STATUS : savedStatus || DEFAULT_FILING_STATUS);
                setHasSavedWages(false);
            }
        } catch (e) {
            // 404 / empty profile -> user has not added wages for this year yet
            console.log("tax profile error", e?.response?.data || e);
            setWages("");
            setFilingStatus("Single");
            setHasSavedWages(false);
        } finally {
            setProfileLoading(false);
        }
    }, [fetchReport]);

    useEffect(() => {
        fetchProfile(year);
    }, [year, fetchProfile]);

    const onSave = async () => {
        Keyboard.dismiss();
        const amount = Number(String(wages).replace(/,/g, ""));
        if (!wages || Number.isNaN(amount) || amount <= 0) {
            CustomToast.show("Please enter valid total wages");
            return;
        }
        setSaving(true);
        try {
            await updateTaxProfileService({
                taxYear: Number(year),
                totalWages: amount,
                filingStatus,
            });
            setHasSavedWages(true);
            CustomToast.show("Wages saved");
            fetchReport(year);
        } catch (e) {
            console.log("save tax profile error", e?.response?.data || e);
            CustomToast.show(e?.response?.data?.message || "Could not save wages");
        } finally {
            setSaving(false);
        }
    };

    const onRecalculate = () => {
        if (!hasSavedWages) return;
        fetchReport(year);
    };

    // ---- report fields ----
    const warnings = report?.warnings || [];
    const states = report?.states || [];
    // Tax breakdown = every state's taxes[] flattened into one list
    const breakdown = states.flatMap((s) => s?.taxes || []);
    const totalTax = report?.totalTax;
    const rulebookFetchedAt = report?.rulebook?.fetchedAt;

    const recalcDisabled = !hasSavedWages || reportLoading || profileLoading;

    return (
        <LinearGradient
            colors={['#9ab1fa', '#ffffff']}
            start={{ x: 1, y: 0 }}
            end={{ x: 0.8, y: 0.4 }}
            locations={[0.05, 0.55]}
            style={styles.container}
        >
            <SafeAreaView edges={['top', 'left', 'right']} style={styles.container}>
                <Header title="Tax Calculation" showBack />

                <ScrollView
                    showsVerticalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    contentContainerStyle={{ paddingBottom: 60, paddingTop: 10 }}
                >
                    <Text style={styles.subTitle}>
                        Estimated state, county and city tax by residency status
                    </Text>

                    {/* User + Year */}
                    <View style={styles.card}>
                        <Text style={styles.label}>User</Text>
                        <View style={[styles.input, styles.inputDisabled]}>
                            <Text style={styles.inputText} numberOfLines={1}>
                                {userLabel || "—"}
                            </Text>
                        </View>

                        <View style={styles.row}>
                            <View style={{ flex: 1 }}>
                                <Text style={styles.label}>Tax year</Text>
                                <Dropdown
                                    style={styles.input}
                                    selectedTextStyle={styles.inputText}
                                    data={YEAR_OPTIONS}
                                    labelField="label"
                                    valueField="value"
                                    value={year}
                                    onChange={(item) => setYear(item.value)}
                                />
                            </View>
                            <TouchableOpacity
                                style={[styles.primaryBtn, styles.recalcBtn, recalcDisabled && styles.btnDisabled]}
                                disabled={recalcDisabled}
                                onPress={onRecalculate}
                            >
                                {reportLoading ? (
                                    <ActivityIndicator color="#fff" size="small" />
                                ) : (
                                    <Text style={styles.primaryBtnText}>Recalculate</Text>
                                )}
                            </TouchableOpacity>
                        </View>
                        {!hasSavedWages && !profileLoading && (
                            <Text style={styles.hint}>
                                Add and save your total wages below to calculate tax.
                            </Text>
                        )}
                    </View>

                    {/* Warnings */}
                    {Array.isArray(warnings) && warnings.length > 0 && (
                        <View style={styles.warningCard}>
                            <View style={styles.warningHeader}>
                                <Ionicons name="warning-outline" size={18} color="#92400E" />
                                <Text style={styles.warningTitle}>Figures below need care</Text>
                            </View>
                            {warnings.map((w, i) => (
                                <Text key={i} style={styles.warningText}>
                                    {"• "}{typeof w === "string" ? w : pick(w, "message", "text") || JSON.stringify(w)}
                                </Text>
                            ))}
                        </View>
                    )}

                    {/* Income on file */}
                    <View style={styles.card}>
                        <Text style={styles.cardTitle}>Income on file</Text>
                        {profileLoading ? (
                            <ActivityIndicator color={colors.primary} style={{ marginVertical: 20 }} />
                        ) : (
                            <>
                                <Text style={styles.label}>Total wages ({year})</Text>
                                <TextInput
                                    style={[styles.input, styles.inputText]}
                                    value={wages}
                                    onChangeText={(t) => setWages(t.replace(/[^0-9.]/g, ""))}
                                    keyboardType="decimal-pad"
                                    placeholder="Enter total wages"
                                    placeholderTextColor="#9CA3AF"
                                />

                                <Text style={styles.label}>Filing status</Text>
                                <Dropdown
                                    style={[styles.input, FILING_STATUS_LOCKED && styles.inputDisabled]}
                                    selectedTextStyle={styles.inputText}
                                    disable={FILING_STATUS_LOCKED}
                                    data={FILING_STATUS_OPTIONS}
                                    labelField="label"
                                    valueField="value"
                                    value={filingStatus}
                                    onChange={(item) => setFilingStatus(item.value)}
                                />

                                <View style={[styles.row, { marginTop: 14, alignItems: "center" }]}>
                                    <TouchableOpacity
                                        style={[styles.primaryBtn, saving && styles.btnDisabled]}
                                        disabled={saving}
                                        onPress={onSave}
                                    >
                                        {saving ? (
                                            <ActivityIndicator color="#fff" size="small" />
                                        ) : (
                                            <>
                                                <Ionicons name="save-outline" size={16} color="#fff" />
                                                <Text style={styles.primaryBtnText}>Save</Text>
                                            </>
                                        )}
                                    </TouchableOpacity>
                                    {report && (
                                        <Text style={styles.totalTaxText}>
                                            Estimated total tax:{" "}
                                            <Text style={{ fontWeight: "700", color: "#111827" }}>
                                                {formatMoney(totalTax)}
                                            </Text>
                                        </Text>
                                    )}
                                </View>
                            </>
                        )}
                    </View>

                    {reportLoading && !report && (
                        <ActivityIndicator color={colors.primary} style={{ marginVertical: 20 }} />
                    )}

                    {/* Residency by state */}
                    {states.length > 0 && (
                        <View style={[styles.card, styles.tableCard]}>
                            <Text style={[styles.cardTitle, styles.tableTitle]}>Residency by state</Text>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                                <View>
                                    <View style={[styles.tr, styles.thRow]}>
                                        <Text style={[styles.th, { width: RES_COLS.state }]}>State</Text>
                                        <Text style={[styles.th, styles.num, { width: RES_COLS.daysIn }]}>Days in</Text>
                                        <Text style={[styles.th, styles.num, { width: RES_COLS.travel }]}>Travel</Text>
                                        <Text style={[styles.th, styles.num, { width: RES_COLS.residency }]}>Residency days</Text>
                                        <Text style={[styles.th, styles.num, { width: RES_COLS.threshold }]}>Threshold</Text>
                                        <Text style={[styles.th, { width: RES_COLS.status, paddingLeft: 14 }]}>Status</Text>
                                        <Text style={[styles.th, styles.num, { width: RES_COLS.tax }]}>Tax</Text>
                                    </View>
                                    {states.map((s, i) => {
                                        const r = s?.residency || {};
                                        const st = getStatusStyle(r.verdict);
                                        const hasTax = (s?.taxes || []).length > 0;
                                        return (
                                            <View key={`${s?.state}-${i}`} style={styles.tr}>
                                                <View style={{ width: RES_COLS.state, paddingRight: 10 }}>
                                                    <Text style={styles.stateName}>{s?.state || r.state}</Text>
                                                    {!!r.explanation && <Text style={styles.stateNote}>{r.explanation}</Text>}
                                                </View>
                                                <Text style={[styles.td, styles.num, { width: RES_COLS.daysIn }]}>{r.daysIn ?? 0}</Text>
                                                <Text style={[styles.td, styles.num, styles.muted, { width: RES_COLS.travel }]}>
                                                    {formatDays(r.travelThroughDays)}
                                                </Text>
                                                <Text style={[styles.td, styles.num, styles.bold, { width: RES_COLS.residency }]}>
                                                    {r.residencyDays ?? 0}
                                                </Text>
                                                <Text style={[styles.td, styles.num, styles.muted, { width: RES_COLS.threshold }]}>
                                                    {formatDays(r.threshold)}
                                                </Text>
                                                <View style={{ width: RES_COLS.status, paddingLeft: 14 }}>
                                                    <View style={[styles.badge, { backgroundColor: st.bg }]}>
                                                        <Text style={[styles.badgeText, { color: st.text }]}>{st.label}</Text>
                                                    </View>
                                                </View>
                                                <Text style={[styles.td, styles.num, styles.bold, { width: RES_COLS.tax }]}>
                                                    {hasTax ? formatMoney(s.totalTax) : "—"}
                                                </Text>
                                            </View>
                                        );
                                    })}
                                </View>
                            </ScrollView>
                        </View>
                    )}

                    {/* Tax breakdown */}
                    {breakdown.length > 0 && (
                        <View style={[styles.card, styles.tableCard]}>
                            <Text style={[styles.cardTitle, styles.tableTitle]}>Tax breakdown</Text>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                                <View>
                                    <View style={[styles.tr, styles.thRow]}>
                                        <Text style={[styles.th, { width: TAX_COLS.jurisdiction }]}>Jurisdiction</Text>
                                        <Text style={[styles.th, { width: TAX_COLS.level }]}>Level</Text>
                                        <Text style={[styles.th, { width: TAX_COLS.basis }]}>Basis</Text>
                                        <Text style={[styles.th, styles.num, { width: TAX_COLS.wages }]}>Taxable wages</Text>
                                        <Text style={[styles.th, styles.num, { width: TAX_COLS.rate }]}>Rate</Text>
                                        <Text style={[styles.th, styles.num, { width: TAX_COLS.tax }]}>Tax</Text>
                                    </View>
                                    {breakdown.map((b, i) => (
                                        <View key={`${b?.jurisdiction}-${b?.kind}-${i}`} style={styles.tr}>
                                            <View style={{ width: TAX_COLS.jurisdiction, paddingRight: 10 }}>
                                                <Text style={styles.td}>{b?.jurisdiction}</Text>
                                                {!!b?.note && <Text style={styles.stateNote}>{b.note}</Text>}
                                            </View>
                                            <Text style={[styles.td, { width: TAX_COLS.level }]}>{b?.kind || "—"}</Text>
                                            <Text style={[styles.td, { width: TAX_COLS.basis }]}>{getStatusStyle(b?.basis).label}</Text>
                                            <Text style={[styles.td, styles.num, { width: TAX_COLS.wages }]}>{formatMoney(b?.taxableWages)}</Text>
                                            <Text style={[styles.td, styles.num, { width: TAX_COLS.rate }]}>{formatRate(b?.rate)}</Text>
                                            <Text style={[styles.td, styles.num, styles.bold, { width: TAX_COLS.tax }]}>{formatMoney(b?.tax)}</Text>
                                        </View>
                                    ))}
                                </View>
                            </ScrollView>
                        </View>
                    )}

                    {!!rulebookFetchedAt && (
                        <Text style={styles.footerNote}>
                            Rulebook fetched {rulebookFetchedAt}. Rates are read live from the source
                            spreadsheet, so recalculating later may give a different answer if the
                            sheet has been edited.
                        </Text>
                    )}
                </ScrollView>
            </SafeAreaView>
        </LinearGradient>
    );
}

function mapStateToProps(state) {
    return {
        userData: state.auth.userData,
        loginToken: state.auth.loginToken,
    };
}

export default connect(mapStateToProps)(ReportsExportScreen);

const styles = StyleSheet.create({
    container: { flex: 1 },
    subTitle: { fontSize: 13, color: "#6B7280", marginHorizontal: 16, marginBottom: 4 },

    card: {
        backgroundColor: "#fff",
        borderRadius: 14,
        borderWidth: 1,
        borderColor: "#eee",
        marginHorizontal: 16,
        marginTop: 12,
        padding: 14,
    },
    cardTitle: { fontSize: 16, fontWeight: "600", color: "#111827", marginBottom: 6 },
    label: { fontSize: 13, color: "#4B5563", marginTop: 10, marginBottom: 6 },
    input: {
        height: 46,
        borderWidth: 1,
        borderColor: "#E5E7EB",
        borderRadius: 8,
        paddingHorizontal: 12,
        justifyContent: "center",
        backgroundColor: "#fff",
    },
    inputDisabled: { backgroundColor: "#F3F4F6" },
    inputText: { fontSize: 15, color: "#111827" },
    row: { flexDirection: "row", alignItems: "flex-end", gap: 10 },
    hint: { fontSize: 12, color: "#92400E", marginTop: 8 },

    primaryBtn: {
        backgroundColor: colors.primary,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        height: 46,
        paddingHorizontal: 18,
        borderRadius: 10,
    },
    recalcBtn: { minWidth: 120 },
    btnDisabled: { opacity: 0.5 },
    primaryBtnText: { color: "#fff", fontSize: 15, fontWeight: "600" },
    totalTaxText: { flex: 1, textAlign: "right", fontSize: 13, color: "#6B7280" },

    warningCard: {
        backgroundColor: "#FFFBEB",
        borderWidth: 1,
        borderColor: "#FDE68A",
        borderRadius: 14,
        marginHorizontal: 16,
        marginTop: 12,
        padding: 14,
    },
    warningHeader: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 6 },
    warningTitle: { fontSize: 15, fontWeight: "600", color: "#92400E" },
    warningText: { fontSize: 13, color: "#92400E", lineHeight: 19, marginTop: 2 },

    // TABLES
    tableCard: { paddingHorizontal: 0, paddingBottom: 0, overflow: "hidden" },
    tableTitle: { paddingHorizontal: 14, marginBottom: 10 },
    tr: {
        flexDirection: "row",
        alignItems: "center",
        paddingVertical: 12,
        paddingHorizontal: 14,
        borderTopWidth: 1,
        borderTopColor: "#F3F4F6",
    },
    thRow: { backgroundColor: "#F9FAFB", paddingVertical: 10 },
    th: { fontSize: 12, fontWeight: "700", color: "#374151" },
    td: { fontSize: 13, color: "#111827" },
    num: { textAlign: "right", paddingRight: 4 },
    bold: { fontWeight: "700" },
    muted: { color: "#6B7280" },
    stateName: { fontSize: 14, fontWeight: "600", color: "#111827" },
    stateNote: { fontSize: 11, color: "#6B7280", marginTop: 3, lineHeight: 15 },
    badge: { alignSelf: "flex-start", paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
    badgeText: { fontSize: 11, fontWeight: "600" },

    footerNote: { fontSize: 11, color: "#6B7280", marginHorizontal: 16, marginTop: 14, lineHeight: 16 },
});

// ============================================================================
// OLD Reports & Exports code (commented out, kept for reference)
// ============================================================================
// import React, { useEffect, useState } from "react";
// import {
//     View,
//     Text,
//     TouchableOpacity,
//     StyleSheet,
//     ScrollView,
// } from "react-native";
// import Ionicons from "react-native-vector-icons/Ionicons";
// import Header from "../components/Header";
// import colors from "../theme/colors";
// import { SafeAreaView } from "react-native-safe-area-context";
// import LinearGradient from "react-native-linear-gradient";
// import { connect } from "react-redux";
// import { GET_REPORTS, GET_WEEK_WISE_TIMELINE } from '../redux/actions/action-creator';
// import FeatureGateWrapper from '../components/FeatureGateWrapper';
// import { FEATURES } from '../config/featureAccess';
// import RNFS from 'react-native-fs';
// import ReactNativeBlobUtil from 'react-native-blob-util';
// import { CustomToast } from "../helpers/CommonHelpers";
// import FileViewer from 'react-native-file-viewer';
// 
// function ReportsExportScreen({ GET_WEEK_WISE_TIMELINE, weekWiseTimeline, GET_REPORTS, resportsList, loginToken }) {
//     const [selectedFilter, setSelectedFilter] = useState("Weekly");
// 
//     const filters = ["Weekly", "Monthly", "Quarterly", "Yearly"];
// 
//     const filterToTypeMap = {
//         Weekly: 'weekly',
//         Monthly: 'monthly',
//         Quarterly: 'quarterly',
//         Yearly: 'yearly',
//     };
// 
//     const states = [
//         { name: "Florida", days: "170 / 183", status: "Over Threshold", color: "#FF4D4D" },
//         { name: "New York", days: "95 / 183", status: "Below Threshold", color: "#28C76F" },
//         { name: "California", days: "120 / 183", status: "At Risk", color: "#FFC107" },
//         { name: "Utah", days: "50 / 183", status: "Well Below", color: "#28C76F" },
//     ];
// 
// 
// 
//     const getTodayDate = () => {
//         return new Date().toLocaleDateString("en-CA").split('T')[0];
//     };
// 
//     const onFilterChange = (item) => {
//         setSelectedFilter(item);
// 
//         GET_REPORTS({
//             type: filterToTypeMap[item],
//             date: getTodayDate(),
//         });
//     };
// 
//     const getCurrentWeekDates = () => {
//         const today = new Date();
// 
//         // Clone date to avoid mutation
//         const current = new Date(today);
// 
//         // Get day (0 = Sunday, 1 = Monday ...)
//         const day = current.getDay();
// 
//         // Monday as start of week
//         const diffToMonday = day === 0 ? -6 : 1 - day;
// 
//         const startOfWeek = new Date(current);
//         startOfWeek.setDate(current.getDate() + diffToMonday);
// 
//         const endOfWeek = new Date(startOfWeek);
//         endOfWeek.setDate(startOfWeek.getDate() + 6);
// 
//         const formatDate = (date) =>
//             date.toLocaleDateString("en-CA").split('T')[0]; // YYYY-MM-DD
// 
//         return {
//             start: formatDate(startOfWeek),
//             end: formatDate(endOfWeek),
//         };
//     };
// 
//     const getColorByStatus = (status) => {
//         // const percentage = (days / threshold) * 100;
// 
//         if (status === "WELL_BELOW") {
//             return '#65C466';
//         } else if (status === "AT_RISK") {
//             return '#EBB408';
//         } else {
//             return '#EE4444';
//         }
//     };
// 
// 
// 
//     const handleExport = async () => {
//         try {
//             const type = filterToTypeMap[selectedFilter];
//             const date = getTodayDate();
// 
//             const url = `https://stage.mydomigo.com/api/dashboard/v2/reports/export?type=${type}&format=pdf&date=${date}`;
// 
//             const { config, fs } = ReactNativeBlobUtil;
// 
//             const filePath =
//                 Platform.OS === 'ios'
//                     ? `${fs.dirs.DocumentDir}/report-${type}.pdf`
//                     : `${fs.dirs.DownloadDir}/report-${type}.pdf`;
// 
//             const res = await config({
//                 fileCache: true,
//                 path: filePath,
//             }).fetch('GET', url, {
//                 Authorization: `Bearer ${loginToken}`,
//                 Accept: 'application/pdf',
//             });
// 
//             const savedPath = res.path();
// 
//             console.log('File saved at:', savedPath);
// 
//             await FileViewer.open(savedPath);
// 
//             CustomToast.show('File saved successfully!');
//         } catch (error) {
//             console.log('Download error:', error);
//         }
//     };
// 
//     useEffect(() => {
//         const today = new Date();
//         const { start, end } = getCurrentWeekDates();
// 
//         GET_WEEK_WISE_TIMELINE({ start, end });;
//         GET_REPORTS({
//             type: 'weekly',
//             date: getTodayDate(),
//         });
//     }, []);
// 
//     console.log('weekWiseTimelineeeeeeeeeee', weekWiseTimeline);
//     console.log('resportsList>>>>>>>>>>>>', resportsList);
// 
//     return (
//         <LinearGradient
//             colors={['#9ab1fa', '#ffffff']}
//             start={{ x: 1, y: 0 }}
//             end={{ x: 0.8, y: 0.4 }}
//             locations={[0.05, 0.55]}
//             style={styles.container}
//         >
//             <SafeAreaView edges={['top', 'left', 'right']} style={styles.container}>
//                 <Header title="Reports and Exports" showBack/>
// 
//                 <ScrollView
//                     showsVerticalScrollIndicator={false}
//                     contentContainerStyle={{ paddingBottom: 60, paddingTop: 10 }}
//                 >
//                     <View style={{ backgroundColor: "#F6F6F6", padding: 10, margin: 10, borderRadius: 10 }}>
//                         <Text style={styles.topTitle}>Financial Year Progress</Text>
//                         <View style={styles.filterRow}>
//                             {filters.map((item) => (
//                                 <TouchableOpacity
//                                     key={item}
//                                     onPress={() => onFilterChange(item)}
//                                     style={[
//                                         styles.filterButton,
//                                         selectedFilter === item && styles.filterButtonActive,
//                                     ]}
//                                 >
//                                     <Text
//                                         style={[
//                                             styles.filterText,
//                                             selectedFilter === item && styles.filterTextActive,
//                                         ]}
//                                     >
//                                         {item}
//                                     </Text>
//                                 </TouchableOpacity>
//                             ))}
//                         </View>
//                     </View>
//                     <View style={styles.summaryContainer}>
//                         <View style={styles.summaryBox}>
//                             <View style={{ flexDirection: 'row', width: '100%', }}>
//                                 <Ionicons name="calendar-outline" size={20} style={{ marginTop: 10 }} color={'#65C466'} />
//                                 <View style={{ marginLeft: 5 }}>
//                                     <Text style={{ ...styles.summaryValue, fontSize: 15, flex: 1, marginRight: 8 }}>Total
//                                         Residency
//                                         Day</Text>
//                                     <Text style={styles.summaryValue}>{resportsList?.summary?.totalResidencyDays}</Text>
//                                     <Text style={styles.summaryLabel}>
//                                         Across all states this financial year.
//                                     </Text>
//                                 </View>
//                             </View>
//                         </View>
// 
//                         <View style={styles.summaryBox}>
//                             {/* <FeatureGateWrapper feature={FEATURES.COMPLIANCE_SCORE} featureName="Compliance Score"> */}
//                             <View style={{ flexDirection: 'row', width: '100%', }}>
//                                 <Ionicons name="stats-chart-outline" size={20} style={{ marginTop: 10 }} color={colors.primary} />
//                                 <View style={{ marginLeft: 5 }}>
//                                     <Text style={{ ...styles.summaryValue, fontSize: 15, flex: 1, marginRight: 8 }}>
//                                         Compliance
//                                         Score</Text>
//                                     <Text style={styles.summaryValue}>{resportsList?.summary?.complianceScore}</Text>
//                                     <Text style={styles.summaryLabel}>
//                                         Your current estimated tax compliance.
//                                     </Text>
//                                 </View>
//                             </View>
//                             {/* </FeatureGateWrapper> */}
//                         </View>
//                     </View>
//                     {/* Table */}
//                     <Text style={styles.sectionTitle}>State-Wise Residency Breakdown</Text>
//                     <View style={styles.card}>
// 
// 
//                         <View style={styles.tableHeader}>
//                             <Text style={[styles.tableHeaderText, { flex: 1.2 }]}>State</Text>
//                             <Text style={[styles.tableHeaderText, { flex: 1 }]}>Days</Text>
//                             <Text style={[styles.tableHeaderText, { flex: 1.2 }]}>Status</Text>
//                         </View>
// 
//                         {resportsList?.stateWise?.map((item, index) => (
//                             <View key={index} style={styles.tableRow}>
//                                 <Text style={[styles.tableText, { flex: 1.2 }]}>{item.state}</Text>
//                                 <Text style={[styles.tableText, { flex: 1 }]}>{item.days} / {item.threshold}</Text>
//                                 <View style={[styles.statusBadge, { backgroundColor: getColorByStatus(item.status) }]}>
//                                     <Text style={styles.statusText}>{item.status}</Text>
//                                 </View>
//                             </View>
//                         ))}
//                     </View>
// 
//                     {/* Export */}
//                     {/* <FeatureGateWrapper feature={FEATURES.EXPORT_REPORTS} featureName="Export Reports"> */}
//                     <View style={styles.exportCard}>
//                         <View style={{ flexDirection: 'row', width: '100%', }}>
//                             <Ionicons name="document-text-outline" style={{ marginTop: 15, width: '25%' }} size={56} color={'#65C466'} />
//                             <View style={{ paddingRight: 10, width: '75%' }}>
//                                 <Text style={styles.exportTitle}>Generate Full Report</Text>
//                                 <Text style={styles.exportDesc}>
//                                     Download a comprehensive report of your tax residency history and compliance status.
//                                 </Text>
// 
//                                 <TouchableOpacity style={styles.exportBtn} onPress={handleExport}>
//                                     <Ionicons name="download-outline" size={18} color="#fff" />
//                                     <Text style={styles.exportBtnText}>Export Now</Text>
//                                 </TouchableOpacity>
//                             </View>
//                         </View>
//                     </View>
//                     {/* </FeatureGateWrapper> */}
// 
//                 </ScrollView>
//             </SafeAreaView>
//         </LinearGradient>
//     );
// }
// 
// function mapStateToProps(state) {
//     return {
//         userData: state.auth.userData,
//         loginToken: state.auth.loginToken,
//         weekWiseTimeline: state.common.weekWiseTimeline,
//         resportsList: state.common.resportsList,
//     };
// }
// 
// 
// const mapDispatchToProps = {
//     GET_WEEK_WISE_TIMELINE,
//     GET_REPORTS,
// };
// 
// export default connect(mapStateToProps, mapDispatchToProps)(ReportsExportScreen);
// 
// const styles = StyleSheet.create({
//     container: { flex: 1 },
// 
//     topTitle: {
//         fontSize: 16,
//         fontWeight: "600",
//         color: "#000",
//         marginHorizontal: 16,
//         marginTop: 10,
//         marginBottom: 10
//     },
// 
//     // FILTER
//     filterRow: {
//         flexDirection: "row",
//         justifyContent: "space-between",
//         marginHorizontal: 16,
//     },
//     filterButton: {
//         backgroundColor: "#fff",
//         paddingVertical: 7,
//         paddingHorizontal: 14,
//         borderRadius: 15,
//         borderWidth: 1,
//         borderColor: "#E5E5E5",
//     },
//     filterButtonActive: {
//         backgroundColor: colors.primary,
//         borderColor: colors.primary,
//     },
//     filterText: { color: "#000", fontSize: 13 },
//     filterTextActive: { color: "#fff", fontWeight: "600" },
// 
//     // SUMMARY
//     summaryContainer: {
//         flexDirection: "row",
//         justifyContent: "space-between",
//         marginTop: 14,
//         marginHorizontal: 16,
//         gap: 10,
//     },
//     summaryBox: {
//         flex: 1,
//         backgroundColor: "#fff",
//         borderRadius: 12,
//         padding: 12,
//         borderWidth: 1,
//         borderColor: "#eee",
//     },
//     summaryValue: { fontSize: 22, fontWeight: "700", marginTop: 4 },
//     summaryLabel: { fontSize: 12, color: "#666", marginTop: 2 },
// 
//     // TABLE
//     card: {
//         backgroundColor: "#fff",
//         borderRadius: 12,
//         borderWidth: 1,
//         borderColor: "#eee",
//         marginHorizontal: 16,
//         marginTop: 0,
//         padding: 14,
//     },
//     sectionTitle: { fontSize: 17, fontWeight: "600", marginBottom: 0, marginTop: 0, padding: 14 },
//     tableHeader: {
//         flexDirection: "row",
//         borderBottomWidth: 1,
//         borderColor: "#eee",
//         paddingBottom: 6,
//         marginBottom: 6,
//     },
//     tableHeaderText: { fontSize: 12, fontWeight: "600", color: "#000" },
//     tableRow: {
//         flexDirection: "row",
//         alignItems: "center",
//         paddingVertical: 7,
//         borderBottomWidth: 1,
//         borderBottomColor: "#f5f5f5",
//     },
//     tableText: { fontSize: 13, color: "#000" },
//     statusBadge: {
//         flex: 1.2,
//         alignItems: "center",
//         paddingVertical: 4,
//         borderRadius: 6,
//     },
//     statusText: { fontSize: 11, fontWeight: "600", color: "#fff" },
// 
//     // EXPORT
//     exportCard: {
//         // backgroundColor: "#F5F9FF",
//         borderRadius: 12,
//         padding: 16,
//         marginHorizontal: 16,
//         marginTop: 20,
//         borderWidth: 0.5,
//         borderColor: '#E0E0E0'
//     },
//     exportTitle: { fontSize: 14, fontWeight: "600", color: "#000", marginTop: 10 },
//     exportDesc: { fontSize: 13, color: "#666", marginTop: 6, marginBottom: 14 },
//     exportBtn: {
//         backgroundColor: colors.primary,
//         flexDirection: "row",
//         justifyContent: "center",
//         alignItems: "center",
//         paddingVertical: 13,
//         borderRadius: 22,
//         gap: 6,
//         width: '60%'
//     },
//     exportBtnText: { color: "#fff", fontSize: 15, fontWeight: "600" },
// });
