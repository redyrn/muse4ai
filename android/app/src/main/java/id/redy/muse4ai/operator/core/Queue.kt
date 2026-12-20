package id.redy.muse4ai.operator.core

/**
 * Antrean offline pembuatan task. request_id dibuat sekali sebelum kirim
 * pertama dan TIDAK berubah saat retry, supaya server bisa idempotent:
 * kiriman ulang sesudah koneksi putus mengembalikan task yang sama,
 * bukan task dobel.
 */
data class QueuedTask(
    val requestId: String,
    val employee: String,
    val prompt: String,
    val title: String?,
    val createdAtEpochMs: Long,
    val attempts: Int = 0,
    val baseUrl: String? = null,
    val deviceId: String? = null
) {
    fun toMap(): Map<String, Any?> = linkedMapOf(
        "request_id" to requestId,
        "employee" to employee,
        "prompt" to prompt,
        "title" to title,
        "created_at" to createdAtEpochMs,
        "attempts" to attempts,
        "base_url" to baseUrl,
        "device_id" to deviceId
    )

    companion object {
        fun fromMap(m: Map<String, Any?>): QueuedTask? {
            val requestId = m.str("request_id") ?: return null
            val employee = m.str("employee") ?: return null
            val prompt = m.str("prompt") ?: return null
            return QueuedTask(
                requestId = requestId,
                employee = employee,
                prompt = prompt,
                title = m.str("title"),
                createdAtEpochMs = (m["created_at"] as? Number)?.toLong() ?: 0L,
                attempts = m.intOrNull("attempts") ?: 0,
                baseUrl = m.str("base_url"),
                deviceId = m.str("device_id")
            )
        }
    }
}

object QueueLogic {

    /** Tambah ke antrean; request_id yang sama tidak diduplikasi. */
    fun add(queue: List<QueuedTask>, item: QueuedTask): List<QueuedTask> {
        if (queue.any { it.requestId == item.requestId }) return queue
        return queue + item
    }

    fun remove(queue: List<QueuedTask>, requestId: String): List<QueuedTask> =
        queue.filterNot { it.requestId == requestId }

    fun markAttempt(queue: List<QueuedTask>, requestId: String): List<QueuedTask> =
        queue.map {
            if (it.requestId == requestId) it.copy(attempts = it.attempts + 1) else it
        }

    fun ensureRequestId(candidate: String?, fallbackPrefix: String = "req"): String {
        val trimmed = candidate?.trim().orEmpty()
        return if (trimmed.isNotEmpty()) trimmed else "$fallbackPrefix-${System.currentTimeMillis()}"
    }

    fun serialize(queue: List<QueuedTask>): String =
        Json.stringify(queue.map { it.toMap() })

    /** Parse defensif: data rusak menghasilkan antrean kosong, bukan crash. */
    fun deserialize(text: String?): List<QueuedTask> {
        if (text.isNullOrBlank()) return emptyList()
        val root = try {
            Json.parse(text)
        } catch (e: Exception) {
            return emptyList()
        }
        return extractObjectList(root).mapNotNull { QueuedTask.fromMap(it) }
            .distinctBy { it.requestId }
    }
}
