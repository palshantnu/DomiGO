// Simple / Complex tax calculation screens ka "Download PDF" button.
//   simple  -> GET /api/tax/report/download?year=&format=pdf
//   complex -> GET /api/tax/complex/report/download?year=&format=pdf
// File phone me save hoti hai aur turant PDF viewer me khulti hai (wahan se share / save).
import React, { useState } from "react";
import {
    ActivityIndicator,
    NativeModules,
    PermissionsAndroid,
    Platform,
    StyleSheet,
    Text,
    TouchableOpacity,
} from "react-native";
import Ionicons from "react-native-vector-icons/Ionicons";
import ReactNativeBlobUtil from "react-native-blob-util";
import FileViewer from "react-native-file-viewer";
import colors from "../theme/colors";
import { store } from "../redux/store";
import { baseURL, refreshTokenIfExpiringSoon } from "../axios/axiosinstance";
import { CustomToast } from "../helpers/CommonHelpers";

const ENDPOINTS = {
    simple: "tax/report/download",
    complex: "tax/complex/report/download",
};

// Error response (JSON) file me likh jaata hai: usse message nikaalo
const readErrorMessage = async (path) => {
    try {
        const text = await ReactNativeBlobUtil.fs.readFile(path, "utf8");
        return JSON.parse(text)?.message;
    } catch (e) {
        return null;
    }
};

// Android: Downloads/DomiGO me save + "Download complete" notification + PDF viewer me kholo
const saveAndOpenOnAndroid = async (cachePath, fileName) => {
    const tracker = NativeModules.LocationTracker;
    if (!tracker?.saveFileToDownloads) {
        // Purana native build (rebuild nahi hua): kam se kam file khol do
        await FileViewer.open(cachePath, { showOpenWithDialog: true });
        return;
    }

    // Android 9 aur neeche Downloads me likhne ke liye permission chahiye
    if (Platform.Version < 29) {
        const granted = await PermissionsAndroid.request(
            PermissionsAndroid.PERMISSIONS.WRITE_EXTERNAL_STORAGE
        );
        if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
            CustomToast.show("Storage permission is needed to save the report.");
            return;
        }
    }

    const uri = await tracker.saveFileToDownloads(cachePath, fileName, "application/pdf");
    await ReactNativeBlobUtil.fs.unlink(cachePath).catch(() => {});
    CustomToast.show("Report saved to Downloads/DomiGO");

    const opened = await tracker.openFileUri(uri, "application/pdf");
    if (!opened) {
        CustomToast.show("Report saved to Downloads/DomiGO. Install a PDF viewer to open it.");
    }
};

export default function TaxReportDownloadButton({ kind = "simple", year, disabled, style }) {
    const [downloading, setDownloading] = useState(false);

    const download = async () => {
        if (downloading) return;
        setDownloading(true);
        let savedPath = null;
        try {
            // blob-util axios interceptors se nahi guzarta: expire hone wala token pehle refresh karo
            await refreshTokenIfExpiringSoon();
            const loginToken = store.getState().auth?.loginToken;
            if (!loginToken) {
                CustomToast.show("Please log in again to download the report.");
                return;
            }

            const url = `${baseURL}${ENDPOINTS[kind]}?year=${encodeURIComponent(year)}&format=pdf`;
            const { fs } = ReactNativeBlobUtil;
            const fileName = `DomiGO-${kind}-tax-report-${year}.pdf`;
            // iOS: app ke Documents (Files app me "DomiGO"). Android: pehle cache me, phir
            // native se public Downloads/DomiGO me copy (Android 10+ seedha Download me nahi likh sakte)
            const dir = Platform.OS === "ios" ? fs.dirs.DocumentDir : fs.dirs.CacheDir;

            const res = await ReactNativeBlobUtil.config({ fileCache: true, path: `${dir}/${fileName}` })
                .fetch("GET", url, {
                    Authorization: `Bearer ${loginToken}`,
                    Accept: "application/pdf",
                });
            savedPath = res.path();

            const status = res.info()?.status;
            if (status !== 200) {
                const message = await readErrorMessage(savedPath);
                await fs.unlink(savedPath).catch(() => {});
                savedPath = null;
                CustomToast.show(
                    status === 401
                        ? "Your session has expired. Please log in again."
                        : message || "Unable to download the report. Please try again."
                );
                return;
            }

            if (Platform.OS === "android") {
                await saveAndOpenOnAndroid(savedPath, fileName);
                savedPath = null;
                return;
            }

            CustomToast.show("Report saved to Files > On My iPhone > DomiGo");
            await FileViewer.open(savedPath, { showOpenWithDialog: true, showAppsSuggestions: true });
        } catch (e) {
            console.log("Tax report download error:", e);
            // File ban gayi lekin kholne wala app nahi mila
            CustomToast.show(
                e?.code === "SAVE_FAILED"
                    ? "Unable to save the report to Downloads."
                    : savedPath
                        ? "Report saved. No app found to open PDF files."
                        : "Unable to download the report. Please check your connection."
            );
        } finally {
            setDownloading(false);
        }
    };

    return (
        <TouchableOpacity
            style={[styles.btn, (disabled || downloading) && styles.btnDisabled, style]}
            onPress={download}
            disabled={disabled || downloading}
            activeOpacity={0.8}
        >
            {downloading ? (
                <ActivityIndicator color={colors.primary} />
            ) : (
                <>
                    <Ionicons name="download-outline" size={18} color={colors.primary} />
                    <Text style={styles.btnText}>Download PDF report ({year})</Text>
                </>
            )}
        </TouchableOpacity>
    );
}

const styles = StyleSheet.create({
    btn: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        marginHorizontal: 16,
        marginTop: 12,
        paddingVertical: 13,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: colors.primary,
        backgroundColor: "#fff",
    },
    btnDisabled: { opacity: 0.5 },
    btnText: { color: colors.primary, fontSize: 15, fontWeight: "600" },
});
