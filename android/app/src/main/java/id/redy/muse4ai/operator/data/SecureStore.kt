package id.redy.muse4ai.operator.data

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import id.redy.muse4ai.operator.core.Json
import id.redy.muse4ai.operator.core.QueueLogic
import id.redy.muse4ai.operator.core.QueuedTask
import id.redy.muse4ai.operator.core.str
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Sesi pairing operator. Tidak pernah berisi cookie/password Muse. */
data class Session(
    val baseUrl: String,
    val accessToken: String,
    val refreshToken: String,
    val deviceId: String,
    val expiresAtEpochSec: Long
)

/**
 * Penyimpanan lokal terenkripsi AES-256-GCM dengan kunci di Android
 * Keystore (kunci tidak pernah keluar dari Keystore). Ciphertext disimpan
 * Base64 di SharedPreferences privat; allowBackup=false di manifest.
 * Isi: sesi token, draft prompt, dan antrean offline.
 */
class SecureStore(context: Context) {

    private val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    // ---------- sesi ----------

    fun saveSession(session: Session) {
        val json = Json.stringify(
            linkedMapOf<String, Any?>(
                "base_url" to session.baseUrl,
                "access_token" to session.accessToken,
                "refresh_token" to session.refreshToken,
                "device_id" to session.deviceId,
                "expires_at" to session.expiresAtEpochSec
            )
        )
        putEncrypted(KEY_SESSION, json)
    }

    fun loadSession(): Session? {
        val map = Json.parseObjectOrNull(getEncrypted(KEY_SESSION)) ?: return null
        val baseUrl = map.str("base_url") ?: return null
        val access = map.str("access_token") ?: return null
        val refresh = map.str("refresh_token") ?: return null
        val deviceId = map.str("device_id") ?: return null
        val expires = (map["expires_at"] as? Number)?.toLong() ?: 0L
        return Session(baseUrl, access, refresh, deviceId, expires)
    }

    /** Logout/revoke lokal: hapus token, draft, dan antrean agar tidak terkirim ke pairing lain. */
    fun clearSession() {
        prefs.edit().remove(KEY_SESSION).remove(KEY_DRAFT).remove(KEY_QUEUE).commit()
    }

    // ---------- draft & antrean ----------

    fun saveDraft(employee: String?, title: String, prompt: String) {
        val json = Json.stringify(
            linkedMapOf<String, Any?>(
                "employee" to employee,
                "title" to title,
                "prompt" to prompt
            )
        )
        putEncrypted(KEY_DRAFT, json)
    }

    /** Triple(employee, title, prompt); kosong bila belum ada draft. */
    fun loadDraft(): Triple<String?, String, String> {
        val map = Json.parseObjectOrNull(getEncrypted(KEY_DRAFT))
            ?: return Triple(null, "", "")
        return Triple(map.str("employee"), map.str("title") ?: "", map.str("prompt") ?: "")
    }

    fun clearDraft() {
        prefs.edit().remove(KEY_DRAFT).commit()
    }

    fun loadQueue(): List<QueuedTask> = QueueLogic.deserialize(getEncrypted(KEY_QUEUE))

    fun saveQueue(queue: List<QueuedTask>) {
        if (queue.isEmpty()) {
            prefs.edit().remove(KEY_QUEUE).commit()
        } else {
            putEncrypted(KEY_QUEUE, QueueLogic.serialize(queue))
        }
    }

    // ---------- enkripsi Keystore ----------

    private fun putEncrypted(key: String, plaintext: String) {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, secretKey())
        val iv = cipher.iv
        val ciphertext = cipher.doFinal(plaintext.toByteArray(Charsets.UTF_8))
        val combined = ByteArray(iv.size + ciphertext.size)
        System.arraycopy(iv, 0, combined, 0, iv.size)
        System.arraycopy(ciphertext, 0, combined, iv.size, ciphertext.size)
        prefs.edit()
            .putString(key, Base64.encodeToString(combined, Base64.NO_WRAP))
            .commit()
    }

    private fun getEncrypted(key: String): String? {
        val encoded = prefs.getString(key, null) ?: return null
        return try {
            val combined = Base64.decode(encoded, Base64.NO_WRAP)
            if (combined.size <= GCM_IV_BYTES) return null
            val iv = combined.copyOfRange(0, GCM_IV_BYTES)
            val ciphertext = combined.copyOfRange(GCM_IV_BYTES, combined.size)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, secretKey(), GCMParameterSpec(GCM_TAG_BITS, iv))
            String(cipher.doFinal(ciphertext), Charsets.UTF_8)
        } catch (e: Exception) {
            // Kunci hilang/data rusak: anggap tidak ada, jangan crash.
            null
        }
    }

    private fun secretKey(): SecretKey {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        (keyStore.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry)?.let {
            return it.secretKey
        }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        val spec = KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        generator.init(spec)
        return generator.generateKey()
    }

    companion object {
        private const val PREFS_NAME = "muse4ai_operator_secure"
        private const val KEY_SESSION = "session_v1"
        private const val KEY_DRAFT = "draft_v1"
        private const val KEY_QUEUE = "queue_v1"
        private const val KEY_ALIAS = "muse4ai_operator_key_v1"
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val GCM_IV_BYTES = 12
        private const val GCM_TAG_BITS = 128
    }
}
