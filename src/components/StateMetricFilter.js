// Filter chips for the per-state tables on the tax calculation screens.
// Metrics mirror the dashboard state card: Days in, Travel Through Days,
// Residency Days, Hours Worked, Days Worked, Est Tax Liability.
import React from "react";
import { ScrollView, Text, TouchableOpacity, StyleSheet } from "react-native";
import colors from "../theme/colors";

export const STATE_METRICS = [
    { key: "all", label: "All" },
    { key: "daysIn", label: "Days In" },
    { key: "travelDays", label: "Travel Through Days" },
    { key: "residencyDays", label: "Residency Days" },
    { key: "hoursWorked", label: "Hours Worked", needsMetrics: true },
    { key: "daysWorked", label: "Days Worked", needsMetrics: true },
    { key: "tax", label: "Est Tax Liability" },
];

const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
};

// Hours/days worked only exist in the dashboard metrics API (state.common.stateWiseMetrics),
// keyed by state name. Same fields the dashboard card uses: hoursWorked, and taxDays as "Days Worked".
export const buildWorkLookup = (stateWiseMetrics) => {
    const map = {};
    (Array.isArray(stateWiseMetrics) ? stateWiseMetrics : []).forEach((m) => {
        if (!m?.state) return;
        map[String(m.state).trim().toLowerCase()] = {
            hoursWorked: num(m.hoursWorked),
            daysWorked: num(m.taxDays),
        };
    });
    return map;
};

export const getWork = (lookup, state) => lookup[String(state || "").trim().toLowerCase()] || null;

// metric === "all" -> rows untouched (screen's default list).
// Otherwise: rows with that metric > 0, largest first.
export const applyStateMetricFilter = (rows, metric, getValue) => {
    if (!metric || metric === "all") return rows;
    return rows
        .filter((r) => num(getValue(r, metric)) > 0)
        .sort((a, b) => num(getValue(b, metric)) - num(getValue(a, metric)));
};

export default function StateMetricFilter({ selected, onSelect, showWorkMetrics = true }) {
    const metrics = STATE_METRICS.filter((m) => showWorkMetrics || !m.needsMetrics);
    return (
        <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.row}
        >
            {metrics.map((m) => {
                const active = selected === m.key;
                return (
                    <TouchableOpacity
                        key={m.key}
                        onPress={() => onSelect(m.key)}
                        style={[styles.chip, active && styles.chipActive]}
                    >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>{m.label}</Text>
                    </TouchableOpacity>
                );
            })}
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    row: { paddingHorizontal: 14, paddingBottom: 10, gap: 8 },
    chip: {
        paddingVertical: 6,
        paddingHorizontal: 12,
        borderRadius: 15,
        borderWidth: 1,
        borderColor: "#E5E7EB",
        backgroundColor: "#fff",
    },
    chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
    chipText: { fontSize: 12, color: "#374151" },
    chipTextActive: { color: "#fff", fontWeight: "600" },
});
