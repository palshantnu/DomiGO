package com.gohome.domigo

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.FileProvider
import java.io.File
import java.io.IOException

/**
 * Report (PDF) downloads: app ke cache me aayi file ko phone ke public "Downloads/DomiGO" folder
 * me save karta hai (Files app / Downloads me dikhti hai), "download complete" notification
 * dikhata hai (tap = file khule) aur file ko PDF viewer me kholta hai.
 *
 * Android 10+ par app seedha Download folder me nahi likh sakta, isliye MediaStore use hota hai.
 */
object FileDownloads {
    private const val TAG = "FileDownloads"
    private const val CHANNEL_ID = "domigo_downloads"
    private const val SUB_FOLDER = "DomiGO"

    // Return: file ka content:// URI (doosre apps ise padh sakte hain)
    @Throws(IOException::class)
    fun saveToDownloads(context: Context, sourcePath: String, fileName: String, mimeType: String): Uri {
        val source = File(sourcePath.removePrefix("file://"))
        if (!source.exists()) throw IOException("Downloaded file not found")

        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val resolver = context.contentResolver
            val relativePath = "${Environment.DIRECTORY_DOWNLOADS}/$SUB_FOLDER"

            // Isi naam ki purani report (isi app ki) hatao, warna "report (1).pdf" banti jaati
            try {
                resolver.delete(
                    MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                    "${MediaStore.Downloads.DISPLAY_NAME}=? AND ${MediaStore.Downloads.RELATIVE_PATH}=?",
                    arrayOf(fileName, "$relativePath/"),
                )
            } catch (e: Exception) {
                Log.w(TAG, "Old file delete skipped: ${e.message}")
            }

            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, fileName)
                put(MediaStore.Downloads.MIME_TYPE, mimeType)
                put(MediaStore.Downloads.RELATIVE_PATH, relativePath)
                put(MediaStore.Downloads.IS_PENDING, 1)
            }
            val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                ?: throw IOException("Unable to create file in Downloads")
            try {
                val out = resolver.openOutputStream(uri) ?: throw IOException("Unable to write file")
                out.use { o -> source.inputStream().use { it.copyTo(o) } }
                values.clear()
                values.put(MediaStore.Downloads.IS_PENDING, 0)
                resolver.update(uri, values, null, null)
            } catch (e: Exception) {
                resolver.delete(uri, null, null)
                throw IOException(e.message ?: "Unable to save file", e)
            }
            uri
        } else {
            // Android 9 aur neeche: WRITE_EXTERNAL_STORAGE (JS pehle maang leta hai)
            @Suppress("DEPRECATION")
            val dir = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), SUB_FOLDER)
            if (!dir.exists() && !dir.mkdirs()) throw IOException("Unable to create Downloads/$SUB_FOLDER")
            val dest = File(dir, fileName)
            source.copyTo(dest, overwrite = true)
            MediaScannerConnection.scanFile(context, arrayOf(dest.absolutePath), arrayOf(mimeType), null)
            FileProvider.getUriForFile(context, "${context.packageName}.provider", dest)
        }
    }

    private fun viewIntent(uri: Uri, mimeType: String): Intent =
        Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, mimeType)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }

    // false = phone me is file type ko kholne wala koi app nahi
    fun open(context: Context, uri: Uri, mimeType: String): Boolean =
        try {
            context.startActivity(viewIntent(uri, mimeType))
            true
        } catch (e: ActivityNotFoundException) {
            Log.w(TAG, "No app to open $mimeType")
            false
        }

    fun showDownloadedNotification(context: Context, uri: Uri, fileName: String, mimeType: String) {
        try {
            val manager = NotificationManagerCompat.from(context)
            if (!manager.areNotificationsEnabled()) return
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val channel = NotificationChannel(CHANNEL_ID, "Downloads", NotificationManager.IMPORTANCE_DEFAULT)
                (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager)
                    .createNotificationChannel(channel)
            }
            val id = fileName.hashCode()
            val pendingIntent = PendingIntent.getActivity(
                context,
                id,
                viewIntent(uri, mimeType),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            val notification = NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle("Download complete")
                .setContentText("$fileName saved to Downloads/$SUB_FOLDER")
                .setStyle(NotificationCompat.BigTextStyle().bigText("$fileName saved to Downloads/$SUB_FOLDER. Tap to open."))
                .setContentIntent(pendingIntent)
                .setAutoCancel(true)
                .build()
            manager.notify(id, notification)
        } catch (e: SecurityException) {
            Log.e(TAG, "Notification permission missing: ${e.message}")
        } catch (e: Exception) {
            Log.e(TAG, "Download notification failed: ${e.message}")
        }
    }
}
