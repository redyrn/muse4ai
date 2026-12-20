package id.redy.muse4ai.operator.core

import java.net.URI
import java.security.MessageDigest

/**
 * Logika murni fitur update langsung dari fork GitHub Redy
 * (redyrn/muse4ai). Tanpa Android/network supaya bisa di-unit-test:
 * parsing manifest `latest.json`, perbandingan versi, keputusan
 * update/downgrade, allowlist host/path, dan verifikasi SHA-256.
 *
 * Manifest direncanakan terbit di:
 * https://github.com/redyrn/muse4ai/releases/latest/download/latest.json
 * dengan skema {version, date, page, notes:[{en,vi}], windows:{...},
 * android:{version, versionCode, url, sha256, bytes}}. Bagian windows
 * diabaikan Android. Tag asset Android boleh sama dengan release Windows;
 * yang divalidasi adalah host + pola path, bukan nama tag.
 */
object UpdateCore {

    const val MANIFEST_URL =
        "https://github.com/redyrn/muse4ai/releases/latest/download/latest.json"

    /** Batas ukuran manifest yang diterima (256 KiB, jauh di atas kebutuhan). */
    const val MAX_MANIFEST_BYTES: Long = 256L * 1024

    /** Batas keras ukuran APK update (100 MiB; gate APK sendiri ≤ 25 MB). */
    const val MAX_APK_BYTES: Long = 100L * 1024 * 1024

    /** Flag opt-in rilis prerelease; default false agar kanal stabil tetap terjaga. */
    const val DEFAULT_INCLUDE_PRERELEASE: Boolean = false

    fun shouldAcceptRelease(isPrerelease: Boolean, includePrerelease: Boolean = DEFAULT_INCLUDE_PRERELEASE): Boolean =
        includePrerelease || !isPrerelease

    private const val REPO_PATH = "/redyrn/muse4ai"
    private val SHA256_REGEX = Regex("^[0-9a-fA-F]{64}$")
    private val VERSION_REGEX =
        Regex("""^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$""")

    /** Host tujuan redirect unduhan GitHub yang wajar. */
    val REDIRECT_HOSTS: Set<String> = setOf(
        "github.com",
        "objects.githubusercontent.com",
        "release-assets.githubusercontent.com"
    )

    data class AndroidAsset(
        val version: String,
        val versionCode: Int,
        val url: String,
        val sha256: String,
        val bytes: Long
    )

    data class Manifest(
        val releaseVersion: String?,
        val date: String?,
        val pageUrl: String?,
        val notes: List<String>,
        val android: AndroidAsset?
    )

    sealed class ParseResult {
        data class Ok(val manifest: Manifest) : ParseResult()
        data class Error(val message: String) : ParseResult()
    }

    enum class Decision {
        UPDATE_AVAILABLE,
        UP_TO_DATE,
        DOWNGRADE_BLOCKED,
        MISSING_ASSET
    }

    // ---------- parsing manifest ----------

    fun parseManifest(jsonText: String): ParseResult {
        val root = Json.parseObjectOrNull(jsonText)
            ?: return ParseResult.Error("Manifest update tidak terbaca (bukan JSON objek).")

        val pageRaw = root.str("page", "html_url")
        // Halaman rilis yang tidak lolos allowlist dibuang, bukan menggagalkan
        // update: tombol halaman cukup tidak ditampilkan.
        val pageUrl = pageRaw?.takeIf { isAllowedPageUrl(it) }

        val notes = parseNotes(root["notes"])

        val androidRaw = root["android"]
        if (androidRaw == null) {
            return ParseResult.Ok(
                Manifest(root.str("version"), root.str("date"), pageUrl, notes, android = null)
            )
        }
        @Suppress("UNCHECKED_CAST")
        val android = androidRaw as? Map<String, Any?>
            ?: return ParseResult.Error("Manifest update rusak: bagian android bukan objek.")

        val version = android.str("version")
            ?: return ParseResult.Error("Manifest update rusak: android.version kosong.")
        if (parseVersion(version) == null) {
            return ParseResult.Error("Manifest update rusak: android.version tidak valid ($version).")
        }
        val versionCode = integralOrNull(android["versionCode"])
            ?: return ParseResult.Error("Manifest update rusak: android.versionCode tidak valid.")
        if (versionCode <= 0 || versionCode > Int.MAX_VALUE) {
            return ParseResult.Error("Manifest update rusak: android.versionCode di luar rentang.")
        }
        val url = android.str("url")
            ?: return ParseResult.Error("Manifest update rusak: android.url kosong.")
        if (!isAllowedApkUrl(url)) {
            return ParseResult.Error(
                "URL APK update ditolak: harus HTTPS github.com path " +
                    "$REPO_PATH/releases/download/<tag>/<file>.apk."
            )
        }
        val sha256 = android.str("sha256")?.lowercase()
            ?: return ParseResult.Error("Manifest update rusak: android.sha256 kosong.")
        if (!isValidSha256(sha256)) {
            return ParseResult.Error("Manifest update rusak: android.sha256 bukan 64 hex.")
        }
        val bytes = integralOrNull(android["bytes"])
            ?: return ParseResult.Error("Manifest update rusak: android.bytes tidak valid.")
        if (bytes <= 0 || bytes > MAX_APK_BYTES) {
            return ParseResult.Error(
                "Manifest update ditolak: ukuran APK $bytes byte di luar batas " +
                    "1..$MAX_APK_BYTES."
            )
        }

        return ParseResult.Ok(
            Manifest(
                releaseVersion = root.str("version"),
                date = root.str("date"),
                pageUrl = pageUrl,
                notes = notes,
                android = AndroidAsset(version, versionCode.toInt(), url, sha256, bytes)
            )
        )
    }

    /** notes: [{en, vi}, ...] atau string polos; en didahulukan, vi cadangan. */
    private fun parseNotes(raw: Any?): List<String> {
        val list = raw as? List<*> ?: return emptyList()
        return list.mapNotNull { item ->
            when (item) {
                is String -> item.trim().ifBlank { null }
                is Map<*, *> -> {
                    @Suppress("UNCHECKED_CAST")
                    val map = item as Map<String, Any?>
                    (map.str("en") ?: map.str("vi") ?: map.str("id"))?.trim()?.ifBlank { null }
                }
                else -> null
            }
        }.take(20).map { it.take(500) }
    }

    private fun integralOrNull(value: Any?): Long? = when (value) {
        is Number -> {
            val d = value.toDouble()
            if (d.isFinite() && d == Math.floor(d) && Math.abs(d) < 9.0e15) d.toLong() else null
        }
        is String -> value.trim().toLongOrNull()
        else -> null
    }

    // ---------- versi & keputusan ----------

    private data class ParsedVersion(
        val core: List<Long>,
        val prerelease: List<String>
    )

    private fun parseVersion(raw: String): ParsedVersion? {
        val match = VERSION_REGEX.matchEntire(raw.trim().removePrefix("v").removePrefix("V"))
            ?: return null
        val core = listOf(match.groupValues[1], match.groupValues[2], match.groupValues[3])
            .map { if (it.isEmpty()) 0L else it.toLongOrNull() ?: return null }
        val pre = match.groupValues[4]
        val prerelease = if (pre.isEmpty()) emptyList() else pre.split(".")
        if (prerelease.any { it.isEmpty() }) return null
        return ParsedVersion(core, prerelease)
    }

    /**
     * Banding versi semver-ish: negatif bila a < b, 0 bila sama, positif
     * bila a > b; null bila salah satu tidak valid. Rilis penuh lebih baru
     * dari prerelease-nya (1.0.0 > 1.0.0-beta.1).
     */
    fun compareVersions(a: String, b: String): Int? {
        val pa = parseVersion(a) ?: return null
        val pb = parseVersion(b) ?: return null
        for (i in pa.core.indices) {
            if (pa.core[i] != pb.core[i]) return if (pa.core[i] < pb.core[i]) -1 else 1
        }
        if (pa.prerelease.isEmpty() && pb.prerelease.isEmpty()) return 0
        if (pa.prerelease.isEmpty()) return 1
        if (pb.prerelease.isEmpty()) return -1
        val max = maxOf(pa.prerelease.size, pb.prerelease.size)
        for (i in 0 until max) {
            if (i >= pa.prerelease.size) return -1
            if (i >= pb.prerelease.size) return 1
            val xa = pa.prerelease[i]
            val xb = pb.prerelease[i]
            if (xa == xb) continue
            val na = xa.toLongOrNull()
            val nb = xb.toLongOrNull()
            return when {
                na != null && nb != null -> if (na < nb) -1 else 1
                na != null -> -1 // numerik < alfanumerik (semver)
                nb != null -> 1
                else -> if (xa < xb) -1 else 1
            }
        }
        return 0
    }

    /**
     * Update hanya bila versionCode DAN versionName sama-sama lebih baru.
     * Salah satu lebih lama = downgrade/tidak konsisten, selalu ditolak
     * (Android pun menolak versionCode turun saat install menimpa).
     */
    fun evaluate(manifest: Manifest, currentVersion: String, currentVersionCode: Int): Decision {
        val asset = manifest.android ?: return Decision.MISSING_ASSET
        val versionCmp = compareVersions(asset.version, currentVersion)
            ?: return Decision.DOWNGRADE_BLOCKED
        return when {
            asset.versionCode > currentVersionCode && versionCmp > 0 ->
                Decision.UPDATE_AVAILABLE
            asset.versionCode == currentVersionCode && versionCmp == 0 ->
                Decision.UP_TO_DATE
            else -> Decision.DOWNGRADE_BLOCKED
        }
    }

    // ---------- allowlist URL ----------

    private fun parseHttpsUri(raw: String): URI? {
        val uri = try {
            URI(raw.trim())
        } catch (e: Exception) {
            return null
        }
        if (!"https".equals(uri.scheme, ignoreCase = true)) return null
        if (uri.userInfo != null) return null
        if (uri.port != -1 && uri.port != 443) return null
        if (uri.host.isNullOrBlank()) return null
        return uri
    }

    private fun pathSegments(uri: URI): List<String>? {
        val path = uri.rawPath ?: return null
        if (path.contains('\\')) return null
        val segments = path.split('/').filter { it.isNotEmpty() }
        // Tolak traversal / encoding yang menyembunyikan pemisah path.
        for (segment in segments) {
            val lower = segment.lowercase()
            if (segment == "." || segment == ".." ||
                lower.contains("%2f") || lower.contains("%5c") || lower.contains("%2e")
            ) return null
        }
        return segments
    }

    /**
     * URL APK wajib persis:
     * https://github.com/redyrn/muse4ai/releases/download/<tag>/<file>.apk
     * tanpa query/fragment.
     */
    fun isAllowedApkUrl(raw: String): Boolean {
        val uri = parseHttpsUri(raw) ?: return false
        if (!"github.com".equals(uri.host, ignoreCase = true)) return false
        if (uri.rawQuery != null || uri.rawFragment != null) return false
        val segments = pathSegments(uri) ?: return false
        if (segments.size != 6) return false
        if (segments[0] != "redyrn" || segments[1] != "muse4ai" ||
            segments[2] != "releases" || segments[3] != "download"
        ) return false
        val file = segments[5]
        return file.length > 4 && file.endsWith(".apk", ignoreCase = true)
    }

    /** Halaman rilis: https://github.com/redyrn/muse4ai/releases/... */
    fun isAllowedPageUrl(raw: String): Boolean {
        val uri = parseHttpsUri(raw) ?: return false
        if (!"github.com".equals(uri.host, ignoreCase = true)) return false
        if (uri.rawFragment != null) return false
        val segments = pathSegments(uri) ?: return false
        return segments.size >= 3 &&
            segments[0] == "redyrn" && segments[1] == "muse4ai" &&
            segments[2] == "releases"
    }

    /** URL manifest awal wajib persis MANIFEST_URL (path latest/download/latest.json). */
    fun isAllowedManifestUrl(raw: String): Boolean {
        val uri = parseHttpsUri(raw) ?: return false
        if (!"github.com".equals(uri.host, ignoreCase = true)) return false
        if (uri.rawQuery != null || uri.rawFragment != null) return false
        val segments = pathSegments(uri) ?: return false
        return segments == listOf("redyrn", "muse4ai", "releases", "latest", "download", "latest.json")
    }

    /**
     * Tujuan redirect unduhan (manifest/APK): HTTPS dan host GitHub asset
     * yang wajar saja. Bila kembali ke github.com, path harus tetap pola
     * download rilis repo ini (asset bertanda tangan di host
     * objects/release-assets boleh path+query apa pun).
     */
    fun isAllowedDownloadRedirect(raw: String): Boolean {
        val uri = parseHttpsUri(raw) ?: return false
        val host = uri.host.lowercase()
        if (host !in REDIRECT_HOSTS) return false
        if (host != "github.com") return true
        val segments = pathSegments(uri) ?: return false
        return segments.size >= 5 &&
            segments[0] == "redyrn" && segments[1] == "muse4ai" &&
            segments[2] == "releases" &&
            (segments[3] == "download" ||
                (segments[3] == "latest" && segments.getOrNull(4) == "download"))
    }

    // ---------- checksum ----------

    fun isValidSha256(raw: String): Boolean = SHA256_REGEX.matches(raw.trim())

    fun sha256Hex(data: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(data)
            .joinToString("") { "%02x".format(it) }

    fun verifySha256(expectedHex: String, actualHex: String): Boolean {
        if (!isValidSha256(expectedHex) || !isValidSha256(actualHex)) return false
        return MessageDigest.isEqual(
            expectedHex.trim().lowercase().toByteArray(Charsets.US_ASCII),
            actualHex.trim().lowercase().toByteArray(Charsets.US_ASCII)
        )
    }
}
