// ============================================================================
// Simple Tax Calculation: one total-wages figure, apportioned by working days.
// Opened from the Reports chooser (ReportsExportScreen).
// ============================================================================
import React, { useCallback, useEffect, useRef, useState } from "react";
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
import TaxReportDownloadButton from "../components/TaxReportDownloadButton";
import { GET_STATE_WISE_METRICS } from "../redux/actions/action-creator";
import StateMetricFilter, {
    applyStateMetricFilter,
    buildWorkLookup,
    getWork,
} from "../components/StateMetricFilter";
import {
    getTaxProfileService,
    updateTaxProfileService,
    getTaxReportService,
} from "../services/Services";

const CURRENT_YEAR = new Date().getFullYear();
const YEAR_OPTIONS = Array.from({ length: 6 }, (_, i) => {
    const y = String(CURRENT_YEAR - i);
    return { label: y, value: y };
});

// Filing status is locked to "Single" for now. To enable other options later,
// uncomment them below, set FILING_STATUS_LOCKED = false.
const FILING_STATUS_LOCKED = true;
const DEFAULT_FILING_STATUS = "Single";
const FILING_STATUS_OPTIONS = [
    { label: "Single", value: "Single" },
    // { label: "All Filers", value: "All Filers" },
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

// Same colours/labels as the web page
const STATUS_STYLES = {
    RESIDENT: { bg: "#FEE2E2", text: "#991B1B", label: "Resident" },
    NON_RESIDENT: { bg: "#DBEAFE", text: "#1E40AF", label: "Non-resident" },
    NO_INCOME_TAX: { bg: "#F3F4F6", text: "#4B5563", label: "No income tax" },
    REQUIRES_REVIEW: { bg: "#FEF3C7", text: "#92400E", label: "Needs review" },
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
            bg: "#F3F4F6",
            text: "#374151",
            label: status ? toTitle(key) : "—",
        }
    );
};

// Column widths for the two tables (they scroll horizontally on small screens)
const RES_COLS = {
    state: 230, daysIn: 64, travel: 64, residency: 84, hours: 70, worked: 70, threshold: 80, status: 112, tax: 84,
};
const TAX_COLS = { jurisdiction: 210, level: 70, basis: 110, wages: 120, rate: 70, tax: 90 };

function SimpleTaxCalculationScreen({ userData, stateWiseMetrics, GET_STATE_WISE_METRICS }) {
    const [year, setYear] = useState(String(CURRENT_YEAR));
    const [metric, setMetric] = useState("all");

    // Hours / days worked come from the dashboard metrics API (it has no year filter),
    // so those two filters are only offered for the current year.
    useEffect(() => {
        GET_STATE_WISE_METRICS().catch(() => {});
    }, [GET_STATE_WISE_METRICS]);

    const [wages, setWages] = useState("");
    const [filingStatus, setFilingStatus] = useState("Single");
    const [hasSavedWages, setHasSavedWages] = useState(false);
    const [profileLoading, setProfileLoading] = useState(false);
    const [saving, setSaving] = useState(false);

    const [report, setReport] = useState(null);
    const [reportLoading, setReportLoading] = useState(false);
    const requestYear = useRef(year);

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
            if (requestYear.current !== y) return;
            setReport(unwrap(res));
        } catch (e) {
            console.log("tax report error", e?.response?.data || e);
            if (requestYear.current !== y) return;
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
            if (requestYear.current !== y) return;
            const profile = unwrap(res);
            const savedWages = pick(profile, "totalWages", "wages") ?? profile?.income?.totalWages;
            const savedStatus = pick(profile, "filingStatus") ?? profile?.income?.filingStatus;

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
            if (requestYear.current !== y) return;
            setWages("");
            setFilingStatus("Single");
            setHasSavedWages(false);
        } finally {
            setProfileLoading(false);
        }
    }, [fetchReport]);

    useEffect(() => {
        requestYear.current = year;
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
    const showWorkMetrics = year === String(CURRENT_YEAR);
    const workLookup = buildWorkLookup(stateWiseMetrics);
    const metricValue = (s, key) => {
        const r = s?.residency || {};
        switch (key) {
            case "daysIn": return r.daysIn;
            case "travelDays": return r.travelThroughDays;
            case "residencyDays": return r.residencyDays;
            case "hoursWorked": return getWork(workLookup, s?.state)?.hoursWorked;
            case "daysWorked": return getWork(workLookup, s?.state)?.daysWorked;
            case "tax": return s?.totalTax;
            default: return 0;
        }
    };
    const allStates = report?.states || [];
    const activeMetric = !showWorkMetrics && (metric === "hoursWorked" || metric === "daysWorked") ? "all" : metric;
    const states = applyStateMetricFilter(allStates, activeMetric, metricValue);
    // highlight the column of the selected filter
    const hl = (key) => (activeMetric === key ? styles.hlCell : null);
    // Tax breakdown = every state's taxes[] flattened into one list
    const breakdown = allStates.flatMap((s) => s?.taxes || []);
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
                <Header title="Simple Tax Calculation" showBack />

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
                    {allStates.length > 0 && (
                        <View style={[styles.card, styles.tableCard]}>
                            <Text style={[styles.cardTitle, styles.tableTitle]}>Residency by state</Text>
                            <StateMetricFilter
                                selected={activeMetric}
                                onSelect={setMetric}
                                showWorkMetrics={showWorkMetrics}
                            />
                            {states.length === 0 ? (
                                <Text style={styles.emptyText}>No state matches this filter for {year}.</Text>
                            ) : (
                            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                                <View>
                                    <View style={[styles.tr, styles.thRow]}>
                                        <Text style={[styles.th, { width: RES_COLS.state }]}>State</Text>
                                        <Text style={[styles.th, styles.num, { width: RES_COLS.daysIn }, hl("daysIn")]}>Days in</Text>
                                        <Text style={[styles.th, styles.num, { width: RES_COLS.travel }, hl("travelDays")]}>Travel</Text>
                                        <Text style={[styles.th, styles.num, { width: RES_COLS.residency }, hl("residencyDays")]}>Residency days</Text>
                                        {showWorkMetrics && (
                                            <>
                                                <Text style={[styles.th, styles.num, { width: RES_COLS.hours }, hl("hoursWorked")]}>Hours worked</Text>
                                                <Text style={[styles.th, styles.num, { width: RES_COLS.worked }, hl("daysWorked")]}>Days worked</Text>
                                            </>
                                        )}
                                        <Text style={[styles.th, styles.num, { width: RES_COLS.threshold }]}>Threshold</Text>
                                        <Text style={[styles.th, { width: RES_COLS.status, paddingLeft: 14 }]}>Status</Text>
                                        <Text style={[styles.th, styles.num, { width: RES_COLS.tax }, hl("tax")]}>Tax</Text>
                                    </View>
                                    {states.map((s, i) => {
                                        const r = s?.residency || {};
                                        const st = getStatusStyle(r.verdict);
                                        const work = getWork(workLookup, s?.state);
                                        return (
                                            <View key={`${s?.state}-${i}`} style={styles.tr}>
                                                <View style={{ width: RES_COLS.state, paddingRight: 10 }}>
                                                    <Text style={styles.stateName}>{s?.state || r.state}</Text>
                                                    {!!r.explanation && <Text style={styles.stateNote}>{r.explanation}</Text>}
                                                </View>
                                                <Text style={[styles.td, styles.num, { width: RES_COLS.daysIn }, hl("daysIn")]}>{r.daysIn ?? 0}</Text>
                                                <Text style={[styles.td, styles.num, styles.muted, { width: RES_COLS.travel }, hl("travelDays")]}>
                                                    {Number(r.travelThroughDays) ? `-${r.travelThroughDays}` : "—"}
                                                </Text>
                                                <Text style={[styles.td, styles.num, styles.bold, { width: RES_COLS.residency }, hl("residencyDays")]}>
                                                    {r.residencyDays ?? 0}
                                                </Text>
                                                {showWorkMetrics && (
                                                    <>
                                                        <Text style={[styles.td, styles.num, { width: RES_COLS.hours }, hl("hoursWorked")]}>
                                                            {work ? work.hoursWorked : "—"}
                                                        </Text>
                                                        <Text style={[styles.td, styles.num, { width: RES_COLS.worked }, hl("daysWorked")]}>
                                                            {work ? work.daysWorked : "—"}
                                                        </Text>
                                                    </>
                                                )}
                                                <Text style={[styles.td, styles.num, styles.muted, { width: RES_COLS.threshold }]}>
                                                    {formatDays(r.threshold)}
                                                </Text>
                                                <View style={{ width: RES_COLS.status, paddingLeft: 14 }}>
                                                    <View style={[styles.badge, { backgroundColor: st.bg }]}>
                                                        <Text style={[styles.badgeText, { color: st.text }]}>{st.label}</Text>
                                                    </View>
                                                </View>
                                                <Text style={[styles.td, styles.num, styles.bold, { width: RES_COLS.tax }, hl("tax")]}>
                                                    {Number(s?.totalTax) ? formatMoney(s.totalTax) : "—"}
                                                </Text>
                                            </View>
                                        );
                                    })}
                                </View>
                            </ScrollView>
                            )}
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

                    {/* GET tax/report/download (PDF) */}
                    {report && <TaxReportDownloadButton kind="simple" year={year} />}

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
        stateWiseMetrics: state.common.stateWiseMetrics,
    };
}

const mapDispatchToProps = {
    GET_STATE_WISE_METRICS,
};

export default connect(mapStateToProps, mapDispatchToProps)(SimpleTaxCalculationScreen);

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
    hlCell: { color: colors.primary, fontWeight: "700" },
    emptyText: {
        fontSize: 13,
        color: "#6B7280",
        textAlign: "center",
        paddingVertical: 24,
        borderTopWidth: 1,
        borderTopColor: "#F3F4F6",
    },

    footerNote: { fontSize: 11, color: "#6B7280", marginHorizontal: 16, marginTop: 14, lineHeight: 16 },
});
