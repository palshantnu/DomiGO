// ============================================================================
// Complex Tax Calculation: the W2 is split component by component, each on the
// days that earned it, instead of apportioning one salary figure.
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
    STATE_METRICS,
    applyStateMetricFilter,
    buildWorkLookup,
    getWork,
} from "../components/StateMetricFilter";
import {
    getWageComponentsService,
    updateWageComponentsService,
    getComplexTaxReportService,
} from "../services/Services";

const CURRENT_YEAR = new Date().getFullYear();
const YEAR_OPTIONS = Array.from({ length: 6 }, (_, i) => {
    const y = String(CURRENT_YEAR - i);
    return { label: y, value: y };
});

// Apportioned components, each split on the days shown beside the label
const SPLIT_FIELDS = [
    { key: "salary", label: "Salary", basis: "Working days" },
    { key: "restrictedStock", label: "Restricted stock", basis: "Working days" },
    { key: "holidayPay", label: "Holiday pay", basis: "Holiday days" },
    { key: "sickLeave", label: "Sick leave", basis: "Sick days" },
    { key: "vacationPay", label: "Vacation pay", basis: "Vacation days" },
    { key: "stipends", label: "Stipends", basis: "Working days" },
    { key: "commissionQ1", label: "Commission Q1", basis: "Q1 commission workdays" },
    { key: "commissionQ2", label: "Commission Q2", basis: "Q2 commission workdays" },
    { key: "commissionQ3", label: "Commission Q3", basis: "Q3 commission workdays" },
    { key: "commissionQ4", label: "Commission Q4", basis: "Q4 commission workdays" },
];

// Not apportioned: the whole amount goes to one chosen state
const ASSIGNED_FIELDS = [
    { key: "juryDuty", stateKey: "juryDutyState", label: "Jury duty" },
    { key: "grossUp", stateKey: "grossUpState", label: "Gross up" },
    { key: "other", stateKey: "otherState", label: "Other" },
];

const NONE = "__NONE__";
// State picker offers the states in the report, exactly as the web page does
// (report.states[].state, in API order, no de-duplication).
const extractStateNames = (states = []) =>
    Array.from(new Set(states.map((s) => s?.state).filter(Boolean)));

const emptyForm = () => {
    const f = {};
    SPLIT_FIELDS.forEach(({ key }) => (f[key] = ""));
    ASSIGNED_FIELDS.forEach(({ key, stateKey }) => {
        f[key] = "";
        f[stateKey] = NONE;
    });
    return f;
};

const toNumber = (v) => {
    const n = Number(String(v ?? "").replace(/,/g, ""));
    return Number.isNaN(n) ? 0 : n;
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

const formatPercent = (v) => {
    if (v === undefined || v === null || v === "") return "—";
    const n = Number(v);
    if (Number.isNaN(n)) return String(v);
    return `${n.toFixed(2)}%`;
};

// Same colours/labels as the web page
const STATUS_STYLES = {
    RESIDENT: { bg: "#FEE2E2", text: "#991B1B", label: "Resident" },
    NON_RESIDENT: { bg: "#DBEAFE", text: "#1E40AF", label: "Non-resident" },
    NO_INCOME_TAX: { bg: "#F3F4F6", text: "#4B5563", label: "No income tax" },
    REQUIRES_REVIEW: { bg: "#FEF3C7", text: "#92400E", label: "Needs review" },
};

// Splits a state's allocation into the table columns, as the web page does:
// "Working" is allocation.working only (stipends are inside "Income");
// "Assigned" = jury duty + gross up + other.
const allocationColumns = (a = {}) => ({
    working: toNumber(a.working),
    holiday: toNumber(a.holidayPay),
    sick: toNumber(a.sickLeave),
    vacation: toNumber(a.vacationPay),
    commission: toNumber(a.commission),
    assigned: toNumber(a.juryDuty) + toNumber(a.grossUp) + toNumber(a.other),
    income: toNumber(a.total),
});

const getStatusStyle = (verdict) =>
    STATUS_STYLES[verdict] || { bg: "transparent", text: "#374151", label: verdict || "—" };

// Column widths for the tables (they scroll horizontally on small screens)
const COMP_COLS = { component: 190, basis: 190, entered: 100, allocated: 100 };
const ALLOC_COLS = {
    state: 190, metric: 100, status: 112, share: 90, working: 90, holiday: 80, sick: 80,
    vacation: 80, commission: 120, assigned: 90, income: 100, tax: 90,
};

function ComplexTaxCalculationScreen({ userData, stateWiseMetrics, GET_STATE_WISE_METRICS }) {
    const [year, setYear] = useState(String(CURRENT_YEAR));
    const [metric, setMetric] = useState("all");

    // Hours / days worked come from the dashboard metrics API (it has no year filter),
    // so those two filters are only offered for the current year.
    useEffect(() => {
        GET_STATE_WISE_METRICS().catch(() => {});
    }, [GET_STATE_WISE_METRICS]);
    const [form, setForm] = useState(emptyForm);
    const [hasSaved, setHasSaved] = useState(false);
    const [componentsLoading, setComponentsLoading] = useState(false);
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

    const setField = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

    const applySavedComponents = (saved) => {
        const f = emptyForm();
        if (saved) {
            [...SPLIT_FIELDS, ...ASSIGNED_FIELDS].forEach(({ key }) => {
                f[key] = saved[key] != null ? String(saved[key]) : "";
            });
            ASSIGNED_FIELDS.forEach(({ stateKey }) => (f[stateKey] = saved[stateKey] || NONE));
        }
        setForm(f);
        setHasSaved(!!saved);
    };

    // Like the web page: load the saved W2 components and the report together.
    // The report is fetched even when nothing is saved yet, because its states
    // feed the State pickers; it is only shown once components are saved.
    const loadAll = useCallback(async (y, { refreshForm = true } = {}) => {
        if (refreshForm) setComponentsLoading(true);
        setReportLoading(true);
        const [componentsRes, reportRes] = await Promise.allSettled([
            getWageComponentsService(y),
            getComplexTaxReportService(y),
        ]);
        // User switched year while this was loading: drop the stale answer
        if (requestYear.current !== y) return;

        if (componentsRes.status === "fulfilled") {
            console.log("wage components =>", JSON.stringify(componentsRes.value?.data));
            // result: null -> nothing saved for this year yet
            if (refreshForm) applySavedComponents(componentsRes.value?.data?.result);
        } else {
            console.log("wage components error", componentsRes.reason?.response?.data || componentsRes.reason);
            if (refreshForm) applySavedComponents(null);
            CustomToast.show(componentsRes.reason?.response?.data?.message || "Could not load W2 components");
        }

        if (reportRes.status === "fulfilled") {
            console.log("complex tax report =>", JSON.stringify(reportRes.value?.data));
            setReport(reportRes.value?.data?.result ?? null);
        } else {
            console.log("complex tax report error", reportRes.reason?.response?.data || reportRes.reason);
            setReport(null);
            CustomToast.show(reportRes.reason?.response?.data?.message || "Could not load tax report");
        }

        setComponentsLoading(false);
        setReportLoading(false);
    }, []);

    useEffect(() => {
        requestYear.current = year;
        setReport(null);
        loadAll(year);
    }, [year, loadAll]);

    // "None" + the report's states; a saved state missing from the list is kept so it still shows
    const stateOptions = [
        { label: "None", value: NONE },
        ...Array.from(
            new Set([
                ...extractStateNames(report?.states),
                ...ASSIGNED_FIELDS.map(({ stateKey }) => form[stateKey]).filter((v) => v && v !== NONE),
            ])
        ).map((st) => ({ label: st, value: st })),
    ];

    const onSaveAndRecalculate = async () => {
        Keyboard.dismiss();
        // Same rule as the web page: empty = 0, otherwise a number of zero or more
        const body = { year: Number(year) };
        for (const { key, label } of [...SPLIT_FIELDS, ...ASSIGNED_FIELDS]) {
            const raw = String(form[key] ?? "").trim();
            const n = raw === "" ? 0 : Number(raw);
            if (!Number.isFinite(n) || n < 0) {
                CustomToast.show(`${label} must be a number of zero or more`);
                return;
            }
            body[key] = n;
        }
        ASSIGNED_FIELDS.forEach(({ stateKey }) => {
            body[stateKey] = form[stateKey] === NONE ? null : form[stateKey];
        });

        setSaving(true);
        try {
            await updateWageComponentsService(body);
            setHasSaved(true);
            CustomToast.show("W2 components saved");
            await loadAll(year, { refreshForm: false });
        } catch (e) {
            console.log("save wage components error", e?.response?.data || e);
            CustomToast.show(e?.response?.data?.message || "Could not save W2 components");
        } finally {
            setSaving(false);
        }
    };

    const onRecalculate = () => {
        if (!hasSaved) return;
        loadAll(year);
    };

    // ---- report fields (shown only once W2 components are saved) ----
    const showReport = hasSaved && !!report;
    const warnings = showReport ? report.warnings || [] : [];
    const components = showReport ? report.components || [] : [];
    // Same filter as the web page: states with any allocated income or tax
    const showWorkMetrics = year === String(CURRENT_YEAR);
    const workLookup = buildWorkLookup(stateWiseMetrics);
    const metricValue = (st, key) => {
        const r = st?.residency || {};
        switch (key) {
            case "daysIn": return r.daysIn;
            case "travelDays": return r.travelThroughDays;
            case "residencyDays": return r.residencyDays;
            case "hoursWorked": return getWork(workLookup, st?.state)?.hoursWorked;
            case "daysWorked": return getWork(workLookup, st?.state)?.daysWorked;
            case "tax": return st?.tax;
            default: return 0;
        }
    };
    const activeMetric = !showWorkMetrics && (metric === "hoursWorked" || metric === "daysWorked") ? "all" : metric;
    // "All" = same list as the web page (states with any allocated income or tax).
    // A metric filter searches every state in the report instead.
    const allocations = activeMetric === "all"
        ? (report?.states || []).filter(
            (st) => toNumber(st?.allocation?.total) !== 0 || toNumber(st?.tax) !== 0
        )
        : applyStateMetricFilter(report?.states || [], activeMetric, metricValue);
    // Selected metric gets its own column (Tax already has one, so it is just highlighted)
    const metricColumn = activeMetric !== "all" && activeMetric !== "tax"
        ? STATE_METRICS.find((m) => m.key === activeMetric)
        : null;
    const formatMetric = (st) => {
        if (activeMetric === "hoursWorked" || activeMetric === "daysWorked") {
            const w = getWork(workLookup, st?.state);
            return w ? String(w[activeMetric]) : "—";
        }
        return String(metricValue(st, activeMetric) ?? 0);
    };
    const totalTax = report?.totalTax;
    const unallocated = toNumber(report?.unallocated);
    const rulebook = report?.rulebook;

    const recalcDisabled = !hasSaved || reportLoading || componentsLoading;

    const renderAmountInput = (key) => (
        <TextInput
            style={[styles.input, styles.inputText]}
            value={form[key]}
            onChangeText={(t) => setField(key, t.replace(/[^0-9.]/g, ""))}
            keyboardType="decimal-pad"
            placeholder="0"
            placeholderTextColor="#9CA3AF"
        />
    );

    return (
        <LinearGradient
            colors={['#9ab1fa', '#ffffff']}
            start={{ x: 1, y: 0 }}
            end={{ x: 0.8, y: 0.4 }}
            locations={[0.05, 0.55]}
            style={styles.container}
        >
            <SafeAreaView edges={['top', 'left', 'right']} style={styles.container}>
                <Header title="Complex Tax Calculation" showBack />

                <ScrollView
                    showsVerticalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    contentContainerStyle={{ paddingBottom: 60, paddingTop: 10 }}
                >
                    <Text style={styles.subTitle}>
                        Splits a W2 component by component, each on the days that earned it, instead
                        of apportioning one salary figure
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
                                    <>
                                        <Ionicons name="calculator-outline" size={16} color="#fff" />
                                        <Text style={styles.primaryBtnText}>Recalculate</Text>
                                    </>
                                )}
                            </TouchableOpacity>
                        </View>
                        {!hasSaved && !componentsLoading && (
                            <Text style={styles.hint}>
                                Add and save your W2 breakdown below to calculate tax.
                            </Text>
                        )}
                    </View>

                    {/* Warnings */}
                    {warnings.length > 0 && (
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

                    {/* W2 breakdown form */}
                    <View style={styles.card}>
                        <Text style={styles.cardTitle}>W2 breakdown for {year}</Text>
                        <Text style={styles.cardDesc}>
                            Each component is split on the days that earned it, shown beside the field.
                        </Text>

                        {componentsLoading ? (
                            <ActivityIndicator color={colors.primary} style={{ marginVertical: 20 }} />
                        ) : (
                            <>
                                <View style={styles.grid}>
                                    {SPLIT_FIELDS.map((f) => (
                                        <View key={f.key} style={styles.gridItem}>
                                            <Text style={styles.label} numberOfLines={2}>
                                                {f.label}
                                                <Text style={styles.basisText}>{` · ${f.basis}`}</Text>
                                            </Text>
                                            {renderAmountInput(f.key)}
                                        </View>
                                    ))}
                                </View>

                                <Text style={[styles.cardTitle, { marginTop: 18, fontSize: 15 }]}>
                                    Assigned to a single state
                                </Text>
                                <Text style={styles.cardDesc}>
                                    These are not apportioned. Choose which state each belongs to.
                                </Text>
                                {ASSIGNED_FIELDS.map((f) => (
                                    <View key={f.key} style={styles.row}>
                                        <View style={{ flex: 1 }}>
                                            <Text style={styles.label}>{f.label}</Text>
                                            {renderAmountInput(f.key)}
                                        </View>
                                        <View style={{ flex: 1 }}>
                                            <Text style={styles.label}>State</Text>
                                            <Dropdown
                                                style={styles.input}
                                                selectedTextStyle={styles.inputText}
                                                data={stateOptions}
                                                labelField="label"
                                                valueField="value"
                                                value={form[f.stateKey]}
                                                search
                                                searchPlaceholder="Search state"
                                                inputSearchStyle={styles.inputText}
                                                onChange={(item) => setField(f.stateKey, item.value)}
                                            />
                                        </View>
                                    </View>
                                ))}

                                <TouchableOpacity
                                    style={[styles.primaryBtn, { marginTop: 18 }, saving && styles.btnDisabled]}
                                    disabled={saving}
                                    onPress={onSaveAndRecalculate}
                                >
                                    {saving ? (
                                        <ActivityIndicator color="#fff" size="small" />
                                    ) : (
                                        <>
                                            <Ionicons name="save-outline" size={16} color="#fff" />
                                            <Text style={styles.primaryBtnText}>Save and recalculate</Text>
                                        </>
                                    )}
                                </TouchableOpacity>

                                <Text style={styles.totalsText}>
                                    W2 total:{" "}
                                    <Text style={styles.totalsValue}>{showReport ? formatMoney(report.grossWages ?? 0) : "—"}</Text>
                                    {showReport && unallocated !== 0 && (
                                        <Text style={styles.gapText}>{`  ·  ${formatMoney(unallocated)} unallocated`}</Text>
                                    )}
                                    {"  ·  "}Estimated total tax:{" "}
                                    <Text style={styles.totalsValue}>{showReport ? formatMoney(totalTax ?? 0) : "—"}</Text>
                                </Text>
                            </>
                        )}
                    </View>

                    {reportLoading && !report && (
                        <ActivityIndicator color={colors.primary} style={{ marginVertical: 20 }} />
                    )}

                    {/* Entered against allocated */}
                    {components.length > 0 && (
                        <View style={[styles.card, styles.tableCard]}>
                            <View style={styles.tableHead}>
                                <Text style={styles.cardTitle}>Entered against allocated</Text>
                                <Text style={styles.cardDesc}>Any gap is money that had no matching days to land on.</Text>
                            </View>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                                <View>
                                    <View style={[styles.tr, styles.thRow]}>
                                        <Text style={[styles.th, { width: COMP_COLS.component }]}>Component</Text>
                                        <Text style={[styles.th, { width: COMP_COLS.basis }]}>Split on</Text>
                                        <Text style={[styles.th, styles.num, { width: COMP_COLS.entered }]}>Entered</Text>
                                        <Text style={[styles.th, styles.num, { width: COMP_COLS.allocated }]}>Allocated</Text>
                                    </View>
                                    {components.map((c, i) => {
                                        const gap = Math.abs(toNumber(c?.entered) - toNumber(c?.allocated)) >= 0.01;
                                        return (
                                            <View key={`${c?.label}-${i}`} style={styles.tr}>
                                                <Text style={[styles.td, { width: COMP_COLS.component, paddingRight: 10 }]}>{c?.label}</Text>
                                                <Text style={[styles.td, styles.muted, { width: COMP_COLS.basis, paddingRight: 10 }]}>{c?.basis}</Text>
                                                <Text style={[styles.td, styles.num, { width: COMP_COLS.entered }]}>{formatMoney(c?.entered)}</Text>
                                                <Text style={[styles.td, styles.num, { width: COMP_COLS.allocated }, gap && [styles.gapText, styles.medium]]}>
                                                    {formatMoney(c?.allocated)}
                                                </Text>
                                            </View>
                                        );
                                    })}
                                </View>
                            </ScrollView>
                        </View>
                    )}

                    {/* Allocation by state */}
                    {showReport && (
                        <View style={[styles.card, styles.tableCard]}>
                            <View style={styles.tableHead}>
                                <Text style={styles.cardTitle}>Allocation by state</Text>
                                <Text style={styles.cardDesc}>Shares are that state's portion of each kind of day.</Text>
                            </View>
                            <StateMetricFilter
                                selected={activeMetric}
                                onSelect={setMetric}
                                showWorkMetrics={showWorkMetrics}
                            />
                            {allocations.length === 0 ? (
                                <Text style={styles.emptyText}>
                                    {activeMetric === "all"
                                        ? `No state has any allocated income for ${year}.`
                                        : `No state matches this filter for ${year}.`}
                                </Text>
                            ) : (
                                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                                    <View>
                                        <View style={[styles.tr, styles.thRow]}>
                                            <Text style={[styles.th, { width: ALLOC_COLS.state }]}>State</Text>
                                            {!!metricColumn && (
                                                <Text style={[styles.th, styles.num, styles.hlCell, { width: ALLOC_COLS.metric }]}>
                                                    {metricColumn.label}
                                                </Text>
                                            )}
                                            <Text style={[styles.th, { width: ALLOC_COLS.status, paddingLeft: metricColumn ? 12 : 0 }]}>Status</Text>
                                            <Text style={[styles.th, styles.num, { width: ALLOC_COLS.share }]}>Working share</Text>
                                            <Text style={[styles.th, styles.num, { width: ALLOC_COLS.working }]}>Working</Text>
                                            <Text style={[styles.th, styles.num, { width: ALLOC_COLS.holiday }]}>Holiday</Text>
                                            <Text style={[styles.th, styles.num, { width: ALLOC_COLS.sick }]}>Sick</Text>
                                            <Text style={[styles.th, styles.num, { width: ALLOC_COLS.vacation }]}>Vacation</Text>
                                            <Text style={[styles.th, styles.num, { width: ALLOC_COLS.commission }]}>Commission</Text>
                                            <Text style={[styles.th, styles.num, { width: ALLOC_COLS.assigned }]}>Assigned</Text>
                                            <Text style={[styles.th, styles.num, { width: ALLOC_COLS.income }]}>Income</Text>
                                            <Text style={[styles.th, styles.num, { width: ALLOC_COLS.tax }, activeMetric === "tax" && styles.hlCell]}>Tax</Text>
                                        </View>
                                        {allocations.map((s, i) => {
                                            const c = allocationColumns(s?.allocation);
                                            const st = getStatusStyle(s?.residency?.verdict);
                                            return (
                                                <View key={`${s?.state}-${i}`} style={styles.tr}>
                                                    <View style={{ width: ALLOC_COLS.state, paddingRight: 8 }}>
                                                        <Text style={styles.td}>{s?.state}</Text>
                                                        {!!s?.note && <Text style={styles.rowNote}>{s.note}</Text>}
                                                    </View>
                                                    {!!metricColumn && (
                                                        <Text style={[styles.td, styles.num, styles.hlCell, { width: ALLOC_COLS.metric }]}>
                                                            {formatMetric(s)}
                                                        </Text>
                                                    )}
                                                    <View style={{ width: ALLOC_COLS.status, paddingRight: 8, paddingLeft: metricColumn ? 12 : 0 }}>
                                                        <View style={[styles.badge, { backgroundColor: st.bg }]}>
                                                            <Text style={[styles.badgeText, { color: st.text }]}>{st.label}</Text>
                                                        </View>
                                                    </View>
                                                    <Text style={[styles.td, styles.num, styles.muted, { width: ALLOC_COLS.share }]}>
                                                        {formatPercent(toNumber(s?.allocation?.shares?.working) * 100)}
                                                    </Text>
                                                    <Text style={[styles.td, styles.num, { width: ALLOC_COLS.working }]}>{formatMoney(c.working)}</Text>
                                                    <Text style={[styles.td, styles.num, { width: ALLOC_COLS.holiday }]}>{formatMoney(c.holiday)}</Text>
                                                    <Text style={[styles.td, styles.num, { width: ALLOC_COLS.sick }]}>{formatMoney(c.sick)}</Text>
                                                    <Text style={[styles.td, styles.num, { width: ALLOC_COLS.vacation }]}>{formatMoney(c.vacation)}</Text>
                                                    <View style={{ width: ALLOC_COLS.commission, alignSelf: "flex-start" }}>
                                                        <Text style={[styles.td, styles.num]}>{formatMoney(c.commission)}</Text>
                                                        {/* Q1 · Q2 · Q3 · Q4 */}
                                                        {Array.isArray(s?.allocation?.commissionByQuarter) && (
                                                            <Text style={[styles.rowNote, styles.num]}>
                                                                {s.allocation.commissionByQuarter.map(formatMoney).join(" · ")}
                                                            </Text>
                                                        )}
                                                    </View>
                                                    <Text style={[styles.td, styles.num, { width: ALLOC_COLS.assigned }]}>{formatMoney(c.assigned)}</Text>
                                                    <Text style={[styles.td, styles.num, styles.medium, { width: ALLOC_COLS.income }]}>{formatMoney(c.income)}</Text>
                                                    <Text style={[styles.td, styles.num, { width: ALLOC_COLS.tax }, activeMetric === "tax" && styles.hlCell]}>
                                                        {s?.basis === "NONE" ? "—" : formatMoney(s?.tax ?? 0)}
                                                    </Text>
                                                </View>
                                            );
                                        })}
                                    </View>
                                </ScrollView>
                            )}
                        </View>
                    )}

                    {/* GET tax/complex/report/download (PDF) */}
                    {showReport && <TaxReportDownloadButton kind="complex" year={year} />}

                    {showReport && !!rulebook && (
                        <Text style={styles.footerNote}>
                            Rates from the tax rulebook fetched at {rulebook.fetchedAt}
                            {rulebook.stale ? " (stale — refresh failed)" : ""}. A resident state is
                            taxed on the whole W2; a non-resident state on its allocated income only.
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
        stateWiseMetrics: state.common.stateWiseMetrics,
    };
}

const mapDispatchToProps = {
    GET_STATE_WISE_METRICS,
};

export default connect(mapStateToProps, mapDispatchToProps)(ComplexTaxCalculationScreen);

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
    cardTitle: { fontSize: 16, fontWeight: "600", color: "#111827" },
    cardDesc: { fontSize: 12, color: "#6B7280", marginTop: 4 },
    label: { fontSize: 13, color: "#4B5563", marginTop: 10, marginBottom: 6 },
    basisText: { color: "#9CA3AF" },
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
    grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" },
    gridItem: { width: "48%" },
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
    recalcBtn: { minWidth: 130 },
    btnDisabled: { opacity: 0.5 },
    primaryBtnText: { color: "#fff", fontSize: 15, fontWeight: "600" },
    totalsText: { fontSize: 13, color: "#6B7280", marginTop: 12, textAlign: "right" },
    totalsValue: { fontWeight: "700", color: "#111827" },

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
    tableHead: { paddingHorizontal: 14, marginBottom: 10 },
    tr: {
        flexDirection: "row",
        alignItems: "flex-start",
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
    medium: { fontWeight: "600" },
    hlCell: { color: colors.primary, fontWeight: "700" },
    muted: { color: "#6B7280" },
    gapText: { color: "#B45309" },
    rowNote: { fontSize: 10, color: "#6B7280", marginTop: 2, lineHeight: 13 },
    emptyText: {
        fontSize: 13,
        color: "#6B7280",
        textAlign: "center",
        paddingVertical: 24,
        borderTopWidth: 1,
        borderTopColor: "#F3F4F6",
    },
    badge: { alignSelf: "flex-start", paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
    badgeText: { fontSize: 11, fontWeight: "600" },

    footerNote: { fontSize: 11, color: "#6B7280", marginHorizontal: 16, marginTop: 14, lineHeight: 16 },
});
