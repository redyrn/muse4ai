package id.redy.muse4ai.operator.data

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.core.content.FileProvider
import id.redy.muse4ai.operator.BuildConfig
import id.redy.muse4ai.operator.core.UpdateCore
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext

/** Error update dengan pesan Bahasa Indonesia siap tampil. */
class UpdateException(message: String) : Exception(message)

/**
 * Klien update langsung dari rilis fork GitHub (redyrn/muse4ai).
 *
 * Keamanan:
 * - Hanya HTTPS; URL awal manifest/APK divalidasi allowlist UpdateCore.
 * - Redirect diikuti manual (maks 5) dan setiap tujuan divalidasi:
 *   hanya github.com / objects.githubusercontent.com /
 *   release-assets.githubusercontent.com.
 * - Ukuran manifest & APK dibatasi; APK diverifikasi ukuran persis +
 *   SHA-256 dari manifest sebelum installer dibuka. Gagal verifikasi =
 *   file dihapus dan update dibatalkan.
 * - APK disimpan di cache internal aplikasi; pairing/data tidak disentuh.
 *   Install menimpa aplikasi lewat installer resmi Android.
 */
class UpdateClient(private val context: Context) {

    suspend fun fetchManifest(includePrerelease: Boolean = UpdateCore.DEFAULT_INCLUDE_PRERELEASE): UpdateCore.Manifest = withContext(Dispatchers.IO) {
        val body = openValidated(UpdateCore.MANIFEST_URL, kind = "manifest") { connection ->
            readBounded(connection, UpdateCore.MAX_MANIFEST_BYTES, "Manifest update")
        }
        when (val result = UpdateCore.parseManifest(body.toString(Charsets.UTF_8))) {
            is UpdateCore.ParseResult.Ok -> {
                val manifest = result.manifest
                val releaseVer = manifest.releaseVersion
                if (releaseVer != null && !UpdateCore.shouldAcceptRelease(
                        isPrerelease = releaseVer.contains('-', ignoreCase = false),
                        includePrerelease = includePrerelease
                    )
                ) {
                    throw UpdateException("Rilis prerelease ($releaseVer) dilewati (kanal stabil).")
                }
                manifest
            }
            is UpdateCore.ParseResult.Error -> throw UpdateException(result.message)
        }
    }

    /**
     * Unduh + verifikasi APK ke cache/updates. [onProgress] menerima
     * (byteTerunduh, totalByteManifest). Mengembalikan file .apk siap
     * installer; melempar UpdateException (file parsial/gagal dihapus).
     */
    suspend fun downloadApk(
        asset: UpdateCore.AndroidAsset,
        onProgress: (downloaded: Long, total: Long) -> Unit
    ): File = withContext(Dispatchers.IO) {
        if (!UpdateCore.isAllowedApkUrl(asset.url)) {
            throw UpdateException("URL APK update tidak lolos allowlist GitHub fork.")
        }
        val dir = File(context.cacheDir, "updates").apply { mkdirs() }
        val partFile = File(dir, "Muse4AI-Android-Operator-${asset.version}.apk.part")
        val apkFile = File(dir, "Muse4AI-Android-Operator-${asset.version}.apk")
        partFile.delete()
        try {
            openValidated(asset.url, kind = "APK") { connection ->
                val declared = connection.contentLengthLong
                if (declared > UpdateCore.MAX_APK_BYTES) {
                    throw UpdateException(
                        "APK update terlalu besar ($declared byte, batas " +
                            "${UpdateCore.MAX_APK_BYTES}). Update dibatalkan."
                    )
                }
                if (declared >= 0 && declared != asset.bytes) {
                    throw UpdateException(
                        "Ukuran APK dari server ($declared byte) tidak sama dengan " +
                            "manifest (${asset.bytes} byte). Update dibatalkan."
                    )
                }
                val digest = MessageDigest.getInstance("SHA-256")
                var downloaded = 0L
                var lastReportedPercent = -1
                connection.inputStream.use { input ->
                    partFile.outputStream().use { output ->
                        val buffer = ByteArray(64 * 1024)
                        while (true) {
                            currentCoroutineContext().ensureActive()
                            val read = input.read(buffer)
                            if (read < 0) break
                            downloaded += read
                            if (downloaded > asset.bytes ||
                                downloaded > UpdateCore.MAX_APK_BYTES
                            ) {
                                throw UpdateException(
                                    "Unduhan APK melebihi ukuran manifest " +
                                        "(${asset.bytes} byte). Update dibatalkan."
                                )
                            }
                            digest.update(buffer, 0, read)
                            output.write(buffer, 0, read)
                            val percent = if (asset.bytes > 0) {
                                (downloaded * 100 / asset.bytes).toInt()
                            } else 0
                            if (percent != lastReportedPercent) {
                                lastReportedPercent = percent
                                withContext(Dispatchers.Main) {
                                    onProgress(downloaded, asset.bytes)
                                }
                            }
                        }
                    }
                }
                if (downloaded != asset.bytes) {
                    throw UpdateException(
                        "Unduhan APK tidak lengkap ($downloaded dari ${asset.bytes} " +
                            "byte). Update dibatalkan, coba lagi."
                    )
                }
                val actualSha = digest.digest().joinToString("") { "%02x".format(it) }
                if (!UpdateCore.verifySha256(asset.sha256, actualSha)) {
                    throw UpdateException(
                        "Checksum SHA-256 APK tidak cocok dengan manifest. " +
                            "File dihapus dan update dibatalkan demi keamanan."
                    )
                }
            }
            apkFile.delete()
            if (!partFile.renameTo(apkFile)) {
                partFile.copyTo(apkFile, overwrite = true)
                partFile.delete()
            }
            apkFile
        } catch (e: CancellationException) {
            partFile.delete()
            throw e
        } catch (e: UpdateException) {
            partFile.delete()
            throw e
        } catch (e: IOException) {
            partFile.delete()
            throw UpdateException(
                "Unduhan update gagal (jaringan): ${e.message ?: "tidak terjangkau"}. " +
                    "Periksa koneksi lalu coba lagi."
            )
        }
    }

    /**
     * Buka koneksi HTTPS dengan redirect manual tervalidasi, lalu jalankan
     * [block] pada koneksi final berstatus 2xx.
     */
    private suspend fun <T> openValidated(
        initialUrl: String,
        kind: String,
        block: suspend (HttpURLConnection) -> T
    ): T {
        var current = initialUrl
        var redirects = 0
        while (true) {
            currentCoroutineContext().ensureActive()
            val connection = (URL(current).openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                connectTimeout = 15_000
                readTimeout = 60_000
                setRequestProperty(
                    "User-Agent",
                    "Muse4AI-Operator-Android/${BuildConfig.VERSION_NAME}"
                )
                setRequestProperty("Accept", "application/json, application/octet-stream")
            }
            try {
                val status = connection.responseCode
                if (status in 300..399) {
                    val location = connection.getHeaderField("Location")
                        ?: throw UpdateException(
                            "Server update mengalihkan tanpa tujuan (HTTP $status)."
                        )
                    redirects++
                    if (redirects > MAX_REDIRECTS) {
                        throw UpdateException("Terlalu banyak redirect saat mengambil $kind update.")
                    }
                    val next = URL(URL(current), location).toString()
                    if (!UpdateCore.isAllowedDownloadRedirect(next)) {
                        throw UpdateException(
                            "Redirect $kind update ke host/path di luar allowlist " +
                                "GitHub ditolak demi keamanan."
                        )
                    }
                    current = next
                    continue
                }
                if (status !in 200..299) {
                    throw UpdateException(
                        when (status) {
                            404 -> "Belum ada rilis update di GitHub fork (HTTP 404). " +
                                "Coba lagi nanti."
                            else -> "Mengambil $kind update gagal (HTTP $status). Coba lagi nanti."
                        }
                    )
                }
                return block(connection)
            } catch (e: IOException) {
                throw UpdateException(
                    "Menghubungi GitHub untuk $kind update gagal: " +
                        "${e.message ?: "jaringan tidak terjangkau"}."
                )
            } finally {
                connection.disconnect()
            }
        }
    }

    private fun readBounded(
        connection: HttpURLConnection,
        maxBytes: Long,
        label: String
    ): ByteArray {
        val declared = connection.contentLengthLong
        if (declared > maxBytes) {
            throw UpdateException("$label terlalu besar ($declared byte, batas $maxBytes).")
        }
        connection.inputStream.use { input ->
            val buffer = ByteArray(16 * 1024)
            val out = java.io.ByteArrayOutputStream()
            var total = 0L
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                total += read
                if (total > maxBytes) {
                    throw UpdateException("$label melebihi batas $maxBytes byte. Dibatalkan.")
                }
                out.write(buffer, 0, read)
            }
            return out.toByteArray()
        }
    }

    companion object {
        private const val MAX_REDIRECTS = 5
    }
}

/** Boleh pasang APK dari aplikasi ini? (izin "install unknown apps") */
fun canInstallPackages(context: Context): Boolean =
    context.packageManager.canRequestPackageInstalls()

/** Intent ke Settings izin pasang aplikasi tak dikenal untuk aplikasi ini. */
fun unknownAppsSettingsIntent(context: Context): Intent =
    Intent(
        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
        Uri.parse("package:${context.packageName}")
    ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

/**
 * Buka installer resmi Android untuk APK terverifikasi via FileProvider.
 * Install menimpa aplikasi yang sama; pairing/data tetap (selama tanda
 * tangan sama — bila beda, Android sendiri yang menolak menimpa).
 */
fun openApkInstaller(context: Context, apkFile: File) {
    val uri = FileProvider.getUriForFile(
        context,
        "${context.packageName}.fileprovider",
        apkFile
    )
    val intent = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(uri, "application/vnd.android.package-archive")
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    try {
        context.startActivity(intent)
    } catch (e: ActivityNotFoundException) {
        throw UpdateException(
            "Installer paket Android tidak ditemukan di perangkat ini. " +
                "APK terverifikasi tetap tersimpan di cache aplikasi."
        )
    }
}

/** Buka halaman rilis GitHub (sudah divalidasi allowlist di UpdateCore). */
fun openReleasePage(context: Context, pageUrl: String) {
    if (!UpdateCore.isAllowedPageUrl(pageUrl)) {
        throw UpdateException("Halaman rilis di luar allowlist GitHub fork ditolak.")
    }
    try {
        context.startActivity(
            Intent(Intent.ACTION_VIEW, Uri.parse(pageUrl))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        )
    } catch (e: ActivityNotFoundException) {
        throw UpdateException("Tidak ada browser untuk membuka halaman rilis.")
    }
}
