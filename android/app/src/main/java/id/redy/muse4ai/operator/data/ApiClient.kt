package id.redy.muse4ai.operator.data

import id.redy.muse4ai.operator.core.AccountStatus
import id.redy.muse4ai.operator.core.Employee
import id.redy.muse4ai.operator.core.Json
import id.redy.muse4ai.operator.core.ServerStatus
import id.redy.muse4ai.operator.core.TaskItem
import id.redy.muse4ai.operator.core.UrlPolicy
import id.redy.muse4ai.operator.core.intOrNull
import id.redy.muse4ai.operator.core.str
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** Error API dengan pesan Bahasa Indonesia siap tampil. */
class ApiException(
    message: String,
    val httpStatus: Int? = null,
    val isNetwork: Boolean = false,
    val sessionExpired: Boolean = false
) : Exception(message)

data class ClaimResult(
    val deviceCode: String,
    val expiresInSec: Int,
    val intervalSec: Int
)

sealed class PollResult {
    object Pending : PollResult()
    data class Approved(val session: Session) : PollResult()
}

/**
 * Klien HTTP Muse4AI operator (HttpURLConnection, tanpa dependency ekstra).
 * Semua base URL divalidasi UrlPolicy sebelum request pertama; token hanya
 * dikirim sebagai Bearer ke alamat hasil validasi itu.
 */
class ApiClient(private val store: SecureStore) {

    // ---------- pairing ----------

    suspend fun claim(baseUrlRaw: String, userCode: String, deviceName: String): Pair<String, ClaimResult> {
        val baseUrl = when (val r = UrlPolicy.validate(baseUrlRaw)) {
            is UrlPolicy.Result.Ok -> r.baseUrl
            is UrlPolicy.Result.Error -> throw ApiException(r.message)
        }
        val body = Json.stringify(
            linkedMapOf<String, Any?>(
                "user_code" to userCode.trim(),
                "device_name" to deviceName.trim().ifBlank { "Android" },
                "platform" to "android",
                "app_version" to APP_VERSION
            )
        )
        val res = rawRequest("POST", "$baseUrl/oauth/device/claim", jsonBody = body)
        if (res.status !in 200..299) throw httpError(res, "Pairing ditolak server")
        val map = Json.parseObjectOrNull(res.body)
            ?: throw ApiException("Respons pairing server tidak terbaca (bukan JSON).")
        val deviceCode = map.str("device_code")
            ?: throw ApiException("Respons pairing tidak berisi device_code.")
        return baseUrl to ClaimResult(
            deviceCode = deviceCode,
            expiresInSec = map.intOrNull("expires_in") ?: 300,
            intervalSec = (map.intOrNull("interval") ?: 5).coerceIn(2, 30)
        )
    }

    suspend fun pollToken(baseUrl: String, deviceCode: String): PollResult {
        val body = Json.stringify(linkedMapOf<String, Any?>("device_code" to deviceCode))
        val res = rawRequest("POST", "$baseUrl/oauth/device/token", jsonBody = body)
        if (res.status == 428) return PollResult.Pending
        val map = Json.parseObjectOrNull(res.body)
        val errorCode = map?.str("error", "code")
        if (errorCode == "authorization_pending" || errorCode == "slow_down") {
            return PollResult.Pending
        }
        if (res.status !in 200..299) throw httpError(res, "Pairing gagal")
        if (map == null) throw ApiException("Respons token server tidak terbaca (bukan JSON).")
        return PollResult.Approved(sessionFromTokenMap(baseUrl, map, fallbackDeviceId = null))
    }

    // ---------- sesi / refresh ----------

    private suspend fun refresh(session: Session): Session = refreshMutex.withLock {
        // UI dan WorkManager dapat refresh bersamaan; yang kedua memakai sesi
        // hasil rotasi pertama, bukan refresh token lama.
        val stored = store.loadSession()
        if (stored != null && stored.refreshToken != session.refreshToken) return@withLock stored
        val form = listOf(
            "grant_type" to "refresh_token",
            "refresh_token" to session.refreshToken,
            "client_id" to session.deviceId
        ).joinToString("&") { (k, v) ->
            "${URLEncoder.encode(k, "UTF-8")}=${URLEncoder.encode(v, "UTF-8")}"
        }
        val res = rawRequest("POST", "${session.baseUrl}/oauth/token", formBody = form)
        val refreshError = Json.parseObjectOrNull(res.body)?.str("error", "code")
        if (res.status == 401 || res.status == 403 || (res.status == 400 && refreshError == "invalid_grant")) {
            throw ApiException(
                "Sesi berakhir atau perangkat dicabut di PC. Pairing ulang dari layar awal.",
                httpStatus = res.status,
                sessionExpired = true
            )
        }
        if (res.status !in 200..299) throw httpError(res, "Perbarui sesi gagal")
        val map = Json.parseObjectOrNull(res.body)
            ?: throw ApiException("Respons refresh server tidak terbaca (bukan JSON).")
        val refreshed = sessionFromTokenMap(session.baseUrl, map, fallbackDeviceId = session.deviceId)
        store.saveSession(refreshed)
        refreshed
    }

    private fun sessionFromTokenMap(
        baseUrl: String,
        map: Map<String, Any?>,
        fallbackDeviceId: String?
    ): Session {
        val access = map.str("access_token")
            ?: throw ApiException("Respons token tidak berisi access_token.")
        val refresh = map.str("refresh_token")
            ?: throw ApiException("Respons token tidak berisi refresh_token.")
        val deviceId = map.str("device_id", "client_id") ?: fallbackDeviceId
            ?: throw ApiException("Respons token tidak berisi device_id.")
        val expiresIn = (map.intOrNull("expires_in") ?: 3600).toLong()
        return Session(
            baseUrl = baseUrl,
            accessToken = access,
            refreshToken = refresh,
            deviceId = deviceId,
            expiresAtEpochSec = System.currentTimeMillis() / 1000 + expiresIn
        )
    }

    // ---------- API Bearer ----------

    suspend fun serverStatus(): ServerStatus {
        val root = authorizedJson("GET", "/v1/server/status")
        val map = root as? Map<String, Any?>
            ?: throw ApiException("Status server tidak terbaca.")
        return ServerStatus.fromMap(map)
    }

    suspend fun accountsStatus(): List<AccountStatus> =
        AccountStatus.listFrom(authorizedJson("GET", "/v1/accounts/status"))

    suspend fun employees(): List<Employee> =
        Employee.listFrom(authorizedJson("GET", "/v1/employees"))

    suspend fun tasks(limit: Int = 50): List<TaskItem> =
        TaskItem.listFrom(authorizedJson("GET", "/v1/tasks?limit=$limit"))

    suspend fun taskDetail(code: String): TaskItem {
        val root = authorizedJson("GET", "/v1/tasks/${encodePath(code)}")
        val map = root as? Map<String, Any?>
            ?: throw ApiException("Detail task tidak terbaca.")
        return TaskItem.fromMap(map)
            ?: throw ApiException("Detail task tidak berisi kode task.")
    }

    suspend fun createTask(
        employee: String,
        prompt: String,
        title: String?,
        requestId: String
    ): TaskItem {
        val body = linkedMapOf<String, Any?>(
            "employee" to employee,
            "prompt" to prompt,
            "request_id" to requestId
        )
        if (!title.isNullOrBlank()) body["title"] = title.trim()
        val root = authorizedJson("POST", "/v1/tasks", Json.stringify(body))
        val map = root as? Map<String, Any?>
        // Server boleh membalas task penuh atau sekadar ack; keduanya sukses.
        return map?.let { TaskItem.fromMap(it) }
            ?: TaskItem(
                code = requestId,
                title = title,
                employee = employee,
                status = "queued",
                prompt = prompt,
                result = null,
                createdAt = null,
                updatedAt = null,
                turns = emptyList(),
                files = emptyList()
            )
    }

    suspend fun followUp(code: String, message: String) {
        authorizedJson(
            "POST",
            "/v1/tasks/${encodePath(code)}/messages",
            Json.stringify(linkedMapOf<String, Any?>("message" to message))
        )
    }

    suspend fun cancel(code: String) {
        authorizedJson("POST", "/v1/tasks/${encodePath(code)}/cancel", "{}")
    }

    suspend fun rerun(code: String) {
        authorizedJson("POST", "/v1/tasks/${encodePath(code)}/rerun", "{}")
    }

    // ---------- internal ----------

    private suspend fun authorizedJson(method: String, path: String, jsonBody: String? = null): Any? {
        var session = store.loadSession()
            ?: throw ApiException("Belum pairing. Selesaikan pairing dulu.", sessionExpired = true)

        // Refresh proaktif bila access token sudah/akan kedaluwarsa.
        if (session.expiresAtEpochSec in 1..(System.currentTimeMillis() / 1000 + 30)) {
            session = refresh(session)
        }

        var res = rawRequest(
            method,
            session.baseUrl + path,
            jsonBody = jsonBody,
            bearer = session.accessToken
        )
        if (res.status == 401) {
            // Sekali refresh + ulangi; sesudah itu menyerah sebagai sesi berakhir.
            session = refresh(session)
            res = rawRequest(
                method,
                session.baseUrl + path,
                jsonBody = jsonBody,
                bearer = session.accessToken
            )
            if (res.status == 401) {
                throw ApiException(
                    "Sesi berakhir atau perangkat dicabut di PC. Pairing ulang dari layar awal.",
                    httpStatus = 401,
                    sessionExpired = true
                )
            }
        }
        if (res.status !in 200..299) throw httpError(res, "Permintaan gagal")
        if (res.body.isBlank()) return emptyMap<String, Any?>()
        return try {
            Json.parse(res.body)
        } catch (e: Exception) {
            throw ApiException("Respons server tidak terbaca (bukan JSON valid).")
        }
    }

    private data class RawResponse(val status: Int, val body: String)

    private suspend fun rawRequest(
        method: String,
        url: String,
        jsonBody: String? = null,
        formBody: String? = null,
        bearer: String? = null
    ): RawResponse = withContext(Dispatchers.IO) {
        val connection = try {
            (URL(url).openConnection() as HttpURLConnection).apply {
                requestMethod = method
                connectTimeout = 15_000
                readTimeout = 30_000
                setRequestProperty("Accept", "application/json")
                setRequestProperty("Accept-Language", "en")
                instanceFollowRedirects = false
                setRequestProperty("User-Agent", "Muse4AI-Operator-Android/$APP_VERSION")
                if (bearer != null) setRequestProperty("Authorization", "Bearer $bearer")
                when {
                    jsonBody != null -> {
                        doOutput = true
                        setRequestProperty("Content-Type", "application/json; charset=utf-8")
                    }
                    formBody != null -> {
                        doOutput = true
                        setRequestProperty(
                            "Content-Type",
                            "application/x-www-form-urlencoded; charset=utf-8"
                        )
                    }
                }
            }
        } catch (e: Exception) {
            throw ApiException(
                "Alamat server tidak bisa dibuka: ${e.message ?: "URL salah"}",
                isNetwork = true
            )
        }
        try {
            val payload = jsonBody ?: formBody
            if (payload != null) {
                connection.outputStream.use { it.write(payload.toByteArray(Charsets.UTF_8)) }
            }
            val status = connection.responseCode
            val stream = if (status in 200..399) connection.inputStream else connection.errorStream
            val body = stream?.use { input ->
                val out = java.io.ByteArrayOutputStream()
                val buffer = ByteArray(16 * 1024)
                var total = 0
                while (true) {
                    val read = input.read(buffer)
                    if (read < 0) break
                    total += read
                    if (total > MAX_RESPONSE_BYTES) {
                        throw ApiException("Respons server terlalu besar untuk dibaca aman di HP.")
                    }
                    out.write(buffer, 0, read)
                }
                String(out.toByteArray(), Charsets.UTF_8)
            } ?: ""
            RawResponse(status, body)
        } catch (e: IOException) {
            throw ApiException(
                "Tidak bisa menghubungi server Muse4AI. Pastikan PC menyala, " +
                    "Muse4AI berjalan, dan HP terhubung Tailscale/LAN yang sama. " +
                    "(${e.message ?: "koneksi gagal"})",
                isNetwork = true
            )
        } finally {
            connection.disconnect()
        }
    }

    private fun httpError(res: RawResponse, prefix: String): ApiException {
        val map = Json.parseObjectOrNull(res.body)
        val serverMessage = map?.str("error_description", "message", "detail", "error")
            ?.take(200)
        val friendly = when (res.status) {
            400 -> "Permintaan ditolak server (400). Periksa kode/isi yang dikirim."
            401 -> "Tidak terautentikasi (401). Sesi mungkin berakhir."
            403 -> "Tidak diizinkan (403). Perangkat ini scope-nya operator; " +
                "aksi admin hanya dari PC."
            404 -> "Tidak ditemukan di server (404). Periksa alamat server dan kode task."
            409 -> "Konflik status di server (409). Muat ulang lalu coba lagi."
            410 -> "Kode sudah kedaluwarsa (410). Minta kode pairing baru di PC."
            429 -> "Terlalu sering mencoba (429). Tunggu sebentar lalu coba lagi."
            in 500..599 -> "Server Muse4AI bermasalah (${res.status}). Cek aplikasi di PC."
            else -> "$prefix (HTTP ${res.status})."
        }
        val message = if (serverMessage.isNullOrBlank()) friendly
        else "$friendly Pesan server: $serverMessage"
        return ApiException(message, httpStatus = res.status)
    }

    private fun encodePath(segment: String): String =
        URLEncoder.encode(segment, "UTF-8").replace("+", "%20")

    companion object {
        val APP_VERSION: String get() = id.redy.muse4ai.operator.BuildConfig.VERSION_NAME
        private const val MAX_RESPONSE_BYTES = 8 * 1024 * 1024
        private val refreshMutex = Mutex()
    }
}
