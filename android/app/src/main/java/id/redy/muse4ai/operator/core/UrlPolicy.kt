package id.redy.muse4ai.operator.core

import java.net.URI

/**
 * Kebijakan alamat server Muse4AI.
 *
 * - HTTPS: host apa pun boleh (sertifikat tetap divalidasi sistem).
 * - HTTP: HANYA loopback, alamat privat RFC1918, CGNAT/Tailscale
 *   100.64.0.0/10, link-local, IPv6 loopback/ULA/link-local,
 *   "localhost", dan hostname "*.local" (mDNS LAN).
 * - HTTP publik selalu ditolak supaya token operator tidak jalan
 *   telanjang lewat internet.
 */
object UrlPolicy {

    sealed class Result {
        data class Ok(val baseUrl: String, val isCleartextPrivate: Boolean) : Result()
        data class Error(val message: String) : Result()
    }

    fun validate(rawInput: String): Result {
        val input = rawInput.trim()
        if (input.isEmpty()) {
            return Result.Error("Alamat server kosong. Contoh: http://100.101.102.103:47821")
        }
        val uri = try {
            URI(input)
        } catch (e: Exception) {
            return Result.Error("Alamat server tidak valid: ${e.message ?: "format salah"}")
        }
        val scheme = uri.scheme?.lowercase()
            ?: return Result.Error("Alamat harus diawali http:// atau https://")
        if (scheme != "http" && scheme != "https") {
            return Result.Error("Skema \"$scheme\" tidak didukung. Pakai http:// (privat) atau https://")
        }
        if (uri.userInfo != null) {
            return Result.Error("Alamat tidak boleh berisi username/password.")
        }
        if (uri.fragment != null || uri.query != null) {
            return Result.Error("Alamat server tidak boleh berisi ?query atau #fragment.")
        }
        val host = uri.host?.lowercase()
            ?: return Result.Error("Hostname/IP server tidak terbaca dari alamat itu.")
        val port = uri.port
        if (port != -1 && port !in 1..65535) {
            return Result.Error("Port server tidak valid.")
        }
        val path = (uri.path ?: "").trimEnd('/')
        if (path.contains("..")) {
            return Result.Error("Path alamat server tidak valid.")
        }

        val cleartext = scheme == "http"
        if (cleartext && !isPrivateOrLoopbackHost(host)) {
            return Result.Error(
                "HTTP publik ditolak demi keamanan token. " +
                    "Pakai alamat Tailscale/LAN (mis. http://100.x.y.z:47821) atau HTTPS."
            )
        }

        val hostForUrl = if (host.contains(':')) "[$host]" else host
        val portPart = if (port == -1) "" else ":$port"
        return Result.Ok("$scheme://$hostForUrl$portPart$path", cleartext)
    }

    fun isPrivateOrLoopbackHost(hostRaw: String): Boolean {
        val host = hostRaw.lowercase().trim('[', ']')
        if (host == "localhost" || host.endsWith(".localhost")) return true
        if (host.endsWith(".local")) return true
        parseIpv4(host)?.let { return isPrivateIpv4(it) }
        if (host.contains(':')) return isPrivateIpv6(host)
        return false
    }

    /** Mengembalikan 4 oktet bila [host] IPv4 ketat, selain itu null. */
    fun parseIpv4(host: String): IntArray? {
        val parts = host.split('.')
        if (parts.size != 4) return null
        val octets = IntArray(4)
        for ((i, part) in parts.withIndex()) {
            if (part.isEmpty() || part.length > 3) return null
            if (!part.all { it.isDigit() }) return null
            if (part.length > 1 && part.startsWith("0")) return null
            val value = part.toInt()
            if (value !in 0..255) return null
            octets[i] = value
        }
        return octets
    }

    fun isPrivateIpv4(o: IntArray): Boolean {
        val a = o[0]
        val b = o[1]
        return when {
            a == 127 -> true                       // loopback 127.0.0.0/8
            a == 10 -> true                        // privat 10.0.0.0/8
            a == 172 && b in 16..31 -> true        // privat 172.16.0.0/12
            a == 192 && b == 168 -> true           // privat 192.168.0.0/16
            a == 100 && b in 64..127 -> true       // CGNAT/Tailscale 100.64.0.0/10
            a == 169 && b == 254 -> true           // link-local 169.254.0.0/16
            a == 0 -> true                         // 0.0.0.0/8 "this host"
            else -> false
        }
    }

    fun isPrivateIpv6(host: String): Boolean {
        val h = host.lowercase()
        if (h == "::1" || h == "::") return true
        val first = h.substringBefore(':')
        if (first.isEmpty()) return false
        val value = first.toIntOrNull(16) ?: return false
        return when {
            value in 0xfc00..0xfdff -> true        // ULA fc00::/7
            value in 0xfe80..0xfebf -> true        // link-local fe80::/10
            else -> false
        }
    }
}
