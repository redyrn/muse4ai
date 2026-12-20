package id.redy.muse4ai.operator

import id.redy.muse4ai.operator.core.UrlPolicy
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class UrlPolicyTest {

    private fun ok(input: String): UrlPolicy.Result.Ok {
        val result = UrlPolicy.validate(input)
        assertTrue("Diharapkan OK untuk $input, dapat $result", result is UrlPolicy.Result.Ok)
        return result as UrlPolicy.Result.Ok
    }

    private fun error(input: String) {
        val result = UrlPolicy.validate(input)
        assertTrue("Diharapkan Error untuk $input, dapat $result", result is UrlPolicy.Result.Error)
    }

    @Test
    fun `http tailscale CGNAT diterima`() {
        val result = ok("http://100.101.102.103:47821")
        assertEquals("http://100.101.102.103:47821", result.baseUrl)
        assertTrue(result.isCleartextPrivate)
        ok("http://100.64.0.1:47821")
        ok("http://100.127.255.254:47821")
    }

    @Test
    fun `http privat dan loopback diterima`() {
        ok("http://192.168.1.10:47821")
        ok("http://10.0.0.5:47821")
        ok("http://172.16.0.1:47821")
        ok("http://172.31.255.1:47821")
        ok("http://127.0.0.1:47821")
        ok("http://localhost:47821")
        ok("http://pc-redy.local:47821")
        ok("http://[::1]:47821")
        ok("http://[fd7a:115c:a1e0::1]:47821")
    }

    @Test
    fun `http publik ditolak`() {
        error("http://8.8.8.8:47821")
        error("http://100.63.0.1:47821")   // tepat di bawah CGNAT
        error("http://100.128.0.1:47821")  // tepat di atas CGNAT
        error("http://172.32.0.1:47821")   // di luar 172.16/12
        error("http://192.167.1.1:47821")
        error("http://example.com:47821")
        error("http://muse4ai.redy.web.id")
        error("http://[2606:4700:4700::1111]:47821")
    }

    @Test
    fun `https publik diterima`() {
        val result = ok("https://muse4ai.example.com")
        assertEquals("https://muse4ai.example.com", result.baseUrl)
        assertTrue(!result.isCleartextPrivate)
        ok("https://100.101.102.103:47821/")
    }

    @Test
    fun `input rusak ditolak`() {
        error("")
        error("100.101.102.103:47821")
        error("ftp://192.168.1.10")
        error("http://user:pass@192.168.1.10:47821")
        error("http://192.168.1.10:47821?x=1")
        error("http://192.168.1.10:99999")
        error("http://999.168.1.10:47821")
    }

    @Test
    fun `normalisasi trailing slash dan path`() {
        assertEquals(
            "http://192.168.1.10:47821",
            ok("  http://192.168.1.10:47821/  ").baseUrl
        )
        assertEquals(
            "https://example.com/muse4ai",
            ok("https://example.com/muse4ai/").baseUrl
        )
    }
}
