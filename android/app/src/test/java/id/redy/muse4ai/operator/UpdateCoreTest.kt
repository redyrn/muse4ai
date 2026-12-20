package id.redy.muse4ai.operator

import id.redy.muse4ai.operator.core.UpdateCore
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class UpdateCoreTest {

    private val sha = "a".repeat(64)

    private fun manifestJson(
        androidVersion: String = "0.4.0",
        androidCode: Int = 4,
        url: String =
            "https://github.com/redyrn/muse4ai/releases/download/v2.1.1-beta.5/" +
                "Muse4AI-Android-Operator-0.4.0.apk",
        sha256: String = sha,
        bytes: Long = 12_345_678
    ): String = """
        {
          "version": "2.1.1-beta.5",
          "date": "2026-12-20",
          "page": "https://github.com/redyrn/muse4ai/releases/tag/v2.1.1-beta.5",
          "notes": [{"en": "Direct update", "vi": "Cap nhat truc tiep"}, {"vi": "Chi tieng Viet"}],
          "windows": {
            "url": "https://github.com/redyrn/muse4ai/releases/download/v2.1.1-beta.5/Muse4AI-Setup.exe",
            "sha256": "$sha", "bytes": 123
          },
          "android": {
            "version": "$androidVersion",
            "versionCode": $androidCode,
            "url": "$url",
            "sha256": "$sha256",
            "bytes": $bytes
          }
        }
    """.trimIndent()

    private fun ok(json: String): UpdateCore.Manifest {
        val result = UpdateCore.parseManifest(json)
        assertTrue("Diharapkan Ok, dapat $result", result is UpdateCore.ParseResult.Ok)
        return (result as UpdateCore.ParseResult.Ok).manifest
    }

    private fun error(json: String) {
        val result = UpdateCore.parseManifest(json)
        assertTrue("Diharapkan Error, dapat $result", result is UpdateCore.ParseResult.Error)
    }

    @Test
    fun `manifest skema fork terparse, notes en didahulukan vi cadangan`() {
        val manifest = ok(manifestJson())
        assertEquals("2.1.1-beta.5", manifest.releaseVersion)
        assertEquals("2026-12-20", manifest.date)
        assertEquals(
            "https://github.com/redyrn/muse4ai/releases/tag/v2.1.1-beta.5",
            manifest.pageUrl
        )
        assertEquals(listOf("Direct update", "Chi tieng Viet"), manifest.notes)
        val asset = manifest.android!!
        assertEquals("0.4.0", asset.version)
        assertEquals(4, asset.versionCode)
        assertEquals(sha, asset.sha256)
        assertEquals(12_345_678L, asset.bytes)
    }

    @Test
    fun `tag android terpisah juga diterima`() {
        val manifest = ok(
            manifestJson(
                url = "https://github.com/redyrn/muse4ai/releases/download/v0.4.0/" +
                    "Muse4AI-Android-Operator-0.4.0.apk"
            )
        )
        assertEquals(4, manifest.android!!.versionCode)
    }

    @Test
    fun `android hilang berarti missing asset bukan error`() {
        val manifest = ok("""{"version":"2.1.1-beta.5","windows":{"url":"x"}}""")
        assertNull(manifest.android)
        assertEquals(
            UpdateCore.Decision.MISSING_ASSET,
            UpdateCore.evaluate(manifest, "0.3.0", 3)
        )
    }

    @Test
    fun `manifest bukan json dan android rusak ditolak`() {
        error("bukan json")
        error("""{"android":"bukan objek"}""")
        error(manifestJson(androidVersion = "bukan-versi!"))
        error(manifestJson(sha256 = "abc"))
        error(manifestJson(bytes = 0))
        error(manifestJson(bytes = UpdateCore.MAX_APK_BYTES + 1))
        error(
            """{"android":{"version":"0.4.0","versionCode":4.5,""" +
                """"url":"https://github.com/redyrn/muse4ai/releases/download/v0.4.0/a.apk",""" +
                """"sha256":"$sha","bytes":10}}"""
        )
    }

    @Test
    fun `url apk di luar allowlist ditolak`() {
        val bad = listOf(
            "http://github.com/redyrn/muse4ai/releases/download/v0.4.0/a.apk",
            "https://evil.example.com/redyrn/muse4ai/releases/download/v0.4.0/a.apk",
            "https://github.com/oranglain/muse4ai/releases/download/v0.4.0/a.apk",
            "https://github.com/redyrn/muse4ai/releases/download/v0.4.0/a.exe",
            "https://github.com/redyrn/muse4ai/releases/download/v0.4.0/sub/a.apk",
            "https://github.com/redyrn/muse4ai/releases/download/v0.4.0/a.apk?x=1",
            "https://github.com/redyrn/muse4ai/releases/download/../a.apk",
            "https://github.com/redyrn/muse4ai/releases/download/%2e%2e/a.apk",
            "https://user:pass@github.com/redyrn/muse4ai/releases/download/v0.4.0/a.apk",
            "https://github.com:8443/redyrn/muse4ai/releases/download/v0.4.0/a.apk",
            "https://objects.githubusercontent.com/redyrn/muse4ai/releases/download/v0.4.0/a.apk"
        )
        for (url in bad) {
            assertFalse("Harus ditolak: $url", UpdateCore.isAllowedApkUrl(url))
            error(manifestJson(url = url))
        }
        assertTrue(
            UpdateCore.isAllowedApkUrl(
                "https://github.com/redyrn/muse4ai/releases/download/v0.4.0/" +
                    "Muse4AI-Android-Operator-0.4.0.apk"
            )
        )
    }

    @Test
    fun `page di luar allowlist dibuang bukan menggagalkan`() {
        val manifest = ok(
            """{"page":"https://evil.example.com/releases/tag/v1","android":null}"""
        )
        assertNull(manifest.pageUrl)
        assertTrue(
            UpdateCore.isAllowedPageUrl(
                "https://github.com/redyrn/muse4ai/releases/tag/v2.1.1-beta.5"
            )
        )
        assertFalse(
            UpdateCore.isAllowedPageUrl("https://github.com/redyrn/muse4ai/issues/1")
        )
    }

    @Test
    fun `redirect hanya host asset github yang wajar`() {
        assertTrue(
            UpdateCore.isAllowedDownloadRedirect(
                "https://objects.githubusercontent.com/github-production-release-asset/1/a.apk?sig=x"
            )
        )
        assertTrue(
            UpdateCore.isAllowedDownloadRedirect(
                "https://release-assets.githubusercontent.com/github-production-release-asset/1/a.apk?sig=x"
            )
        )
        assertTrue(
            UpdateCore.isAllowedDownloadRedirect(
                "https://github.com/redyrn/muse4ai/releases/download/v0.4.0/a.apk"
            )
        )
        assertFalse(UpdateCore.isAllowedDownloadRedirect("https://evil.example.com/a.apk"))
        assertFalse(
            UpdateCore.isAllowedDownloadRedirect(
                "http://objects.githubusercontent.com/a.apk"
            )
        )
        assertFalse(
            UpdateCore.isAllowedDownloadRedirect(
                "https://github.com/oranglain/muse4ai/releases/download/v1/a.apk"
            )
        )
        assertFalse(
            UpdateCore.isAllowedDownloadRedirect(
                "https://raw.githubusercontent.com/redyrn/muse4ai/main/a.apk"
            )
        )
    }

    @Test
    fun `url manifest awal persis latest json fork`() {
        assertTrue(UpdateCore.isAllowedManifestUrl(UpdateCore.MANIFEST_URL))
        assertFalse(
            UpdateCore.isAllowedManifestUrl(
                "https://github.com/redyrn/muse4ai/releases/latest/download/lain.json"
            )
        )
    }

    @Test
    fun `banding versi semver dan prerelease`() {
        assertTrue(UpdateCore.compareVersions("0.4.0", "0.3.0")!! > 0)
        assertTrue(UpdateCore.compareVersions("0.3.0", "0.3.0")!! == 0)
        assertTrue(UpdateCore.compareVersions("0.2.9", "0.3.0")!! < 0)
        assertTrue(UpdateCore.compareVersions("1.0.0", "1.0.0-beta.1")!! > 0)
        assertTrue(UpdateCore.compareVersions("2.1.1-beta.5", "2.1.1-beta.4")!! > 0)
        assertTrue(UpdateCore.compareVersions("v0.4.0", "0.3.9")!! > 0)
        assertNull(UpdateCore.compareVersions("bukan versi", "0.3.0"))
    }

    @Test
    fun `keputusan update uptodate downgrade`() {
        // Terpasang 0.3.0 code 3.
        assertEquals(
            UpdateCore.Decision.UPDATE_AVAILABLE,
            UpdateCore.evaluate(ok(manifestJson()), "0.3.0", 3)
        )
        assertEquals(
            UpdateCore.Decision.UP_TO_DATE,
            UpdateCore.evaluate(
                ok(manifestJson(androidVersion = "0.3.0", androidCode = 3)), "0.3.0", 3
            )
        )
        // Downgrade code + versi.
        assertEquals(
            UpdateCore.Decision.DOWNGRADE_BLOCKED,
            UpdateCore.evaluate(
                ok(manifestJson(androidVersion = "0.2.0", androidCode = 2)), "0.3.0", 3
            )
        )
        // Code naik tapi versi turun: tidak konsisten, tolak.
        assertEquals(
            UpdateCore.Decision.DOWNGRADE_BLOCKED,
            UpdateCore.evaluate(
                ok(manifestJson(androidVersion = "0.2.0", androidCode = 9)), "0.3.0", 3
            )
        )
        // Versi naik tapi code sama: Android menolak menimpa, tolak.
        assertEquals(
            UpdateCore.Decision.DOWNGRADE_BLOCKED,
            UpdateCore.evaluate(
                ok(manifestJson(androidVersion = "0.4.0", androidCode = 3)), "0.3.0", 3
            )
        )
    }

    @Test
    fun `checksum sha256 vektor dikenal dan verifikasi`() {
        // SHA-256("abc") vektor standar.
        val expected =
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        assertEquals(expected, UpdateCore.sha256Hex("abc".toByteArray(Charsets.UTF_8)))
        assertTrue(UpdateCore.verifySha256(expected, expected.uppercase()))
        assertFalse(UpdateCore.verifySha256(expected, sha))
        assertFalse(UpdateCore.verifySha256("bukan-hex", expected))
        assertTrue(UpdateCore.isValidSha256(sha))
        assertFalse(UpdateCore.isValidSha256(sha.drop(1)))
    }
}
