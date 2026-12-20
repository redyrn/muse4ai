package id.redy.muse4ai.operator.core

/**
 * Model hasil parsing defensif respons Muse4AI. Server boleh menambah field
 * kapan pun; field yang tidak dikenal diabaikan, nama field alternatif
 * diterima, dan nilai yang hilang jadi null/“—” di UI, bukan crash.
 */

data class Employee(
    val ref: String,
    val name: String,
    val role: String?,
    val status: String?,
    val description: String?
) {
    companion object {
        fun fromMap(m: Map<String, Any?>): Employee? {
            val ref = m.str("handle", "ref", "slug", "id", "code", "name") ?: return null
            return Employee(
                ref = ref,
                name = m.str("name", "display_name", "title") ?: ref,
                role = m.str("role", "title", "division", "job"),
                status = m.str("status", "state"),
                description = m.str("description", "desc", "about")
            )
        }

        fun listFrom(root: Any?): List<Employee> =
            extractObjectList(root, "employees", "data", "items").mapNotNull { fromMap(it) }
    }
}

data class ServerStatus(
    val name: String?,
    val version: String?,
    val employeeCount: Int?,
    val openTasks: Int?,
    val runningTasks: Int?,
    val attention: List<String>
) {
    companion object {
        fun fromMap(m: Map<String, Any?>): ServerStatus {
            val inner = m.obj("server") ?: m.obj("data") ?: m
            val attentionRaw = inner["attention"] as? List<*>
            val attention = attentionRaw?.mapNotNull { item ->
                when (item) {
                    is String -> item
                    is Map<*, *> -> {
                        @Suppress("UNCHECKED_CAST")
                        run {
                            val am = item as Map<String, Any?>
                            am.str("message", "label") ?: listOfNotNull(am.str("employee"), am.str("reason", "state", "type", "code")).joinToString(": ").ifBlank { null }
                        }
                    }
                    else -> null
                }
            } ?: emptyList()
            return ServerStatus(
                name = inner.str("name", "server_name"),
                version = inner.str("version", "app_version"),
                employeeCount = inner.intOrNull("employee_count", "employees"),
                openTasks = inner.intOrNull("open_tasks", "open"),
                runningTasks = inner.intOrNull("running_tasks", "running"),
                attention = attention
            )
        }
    }
}

data class AccountStatus(
    val employee: String,
    val alias: String?,
    val state: String?,
    val proofLevel: String?,
    val lastVerifiedAt: String?,
    val proxyLabel: String?,
    val proxyHealth: String?,
    val quotaLabel: String?,
    val attention: String?
) {
    companion object {
        fun fromMap(m: Map<String, Any?>): AccountStatus? {
            val employeeField = m["employee"]
            val employee = when (employeeField) {
                is String -> employeeField
                is Map<*, *> -> {
                    @Suppress("UNCHECKED_CAST")
                    (employeeField as Map<String, Any?>).str("handle", "name", "id")
                }
                else -> null
            } ?: m.str("ref", "id", "slug", "account_alias", "name") ?: return null
            val proxy = m.obj("proxy")
            val quota = m.obj("quota")
            val quotaLabel = quota?.str("remaining_label", "label")
                ?: quota?.intOrNull("used_percent")?.let { "Terpakai $it%" }
                ?: m.str("quota_label")
            return AccountStatus(
                employee = employee,
                alias = m.str("account_alias", "alias", "name"),
                state = m.str("state", "status"),
                proofLevel = m.str("proof_level", "proof"),
                lastVerifiedAt = m.str("last_verified_at", "verified_at", "checked_at"),
                proxyLabel = proxy?.str("label", "name") ?: m.str("proxy_label"),
                proxyHealth = proxy?.str("health", "state", "status"),
                quotaLabel = quotaLabel,
                attention = m.str("attention", "warning", "notice")
            )
        }

        fun listFrom(root: Any?): List<AccountStatus> =
            extractObjectList(root, "accounts", "data", "items").mapNotNull { fromMap(it) }
    }
}

data class TaskTurn(
    val role: String?,
    val text: String,
    val at: String?
)

data class TaskFile(
    val id: String?,
    val name: String,
    val sizeLabel: String?
)

data class TaskItem(
    val code: String,
    val title: String?,
    val employee: String?,
    val status: String?,
    val prompt: String?,
    val result: String?,
    val createdAt: String?,
    val updatedAt: String?,
    val turns: List<TaskTurn>,
    val files: List<TaskFile>
) {
    companion object {
        fun fromMap(m: Map<String, Any?>): TaskItem? {
            val inner = m.obj("task") ?: m.obj("data") ?: m
            val code = inner.str("code", "id", "task_code", "task_id") ?: return null
            val employeeField = inner["employee"]
            val employee = when (employeeField) {
                is String -> employeeField
                is Map<*, *> -> {
                    @Suppress("UNCHECKED_CAST")
                    (employeeField as Map<String, Any?>).str("handle", "name", "ref", "id", "slug")
                }
                else -> inner.str("employee_ref", "employee_name", "assignee")
            }
            val turnsRaw = (inner["turns"] as? List<*>)
                ?: (inner["messages"] as? List<*>)
                ?: (inner["history"] as? List<*>)
                ?: emptyList<Any?>()
            val turns = turnsRaw.flatMap { item ->
                @Suppress("UNCHECKED_CAST")
                val tm = item as? Map<String, Any?> ?: return@flatMap emptyList()
                val at = tm.str("created_at", "at", "time", "timestamp")
                val out = mutableListOf<TaskTurn>()
                // Kontrak desktop: turns[].message adalah pesan user dan
                // turns[].answer.text adalah jawaban Muse.
                tm.str("message", "prompt")?.let { out += TaskTurn("user", it, at) }
                val answer = tm.obj("answer")
                val answerText = answer?.str("text") ?: tm.str("answer", "result", "response", "reply")
                answerText?.let { out += TaskTurn("assistant", it, tm.str("ended_at") ?: at) }
                if (out.isEmpty()) {
                    tm.str("text", "content", "body")?.let {
                        out += TaskTurn(tm.str("role", "from", "author", "kind", "origin"), it, at)
                    }
                }
                out
            }
            val resultObj = inner.obj("result")
            val filesRaw = buildList<Any?> {
                addAll((resultObj?.get("files") as? List<*>) ?: emptyList())
                for (item in turnsRaw) {
                    @Suppress("UNCHECKED_CAST")
                    val tm = item as? Map<String, Any?> ?: continue
                    addAll((tm["files"] as? List<*>) ?: emptyList())
                    addAll((tm.obj("answer")?.get("files") as? List<*>) ?: emptyList())
                }
                addAll((inner["files"] as? List<*>) ?: emptyList())
                addAll((inner["assets"] as? List<*>) ?: emptyList())
                addAll((inner["attachments"] as? List<*>) ?: emptyList())
            }
            val files = filesRaw.mapNotNull { item ->
                when (item) {
                    is String -> TaskFile(id = null, name = item, sizeLabel = null)
                    is Map<*, *> -> {
                        @Suppress("UNCHECKED_CAST")
                        val fm = item as Map<String, Any?>
                        val name = fm.str("name", "filename", "file_name", "title", "id")
                            ?: return@mapNotNull null
                        TaskFile(
                            id = fm.str("asset_id", "id"),
                            name = name,
                            sizeLabel = fm.str("size_label")
                                ?: fm.intOrNull("bytes", "size", "size_bytes")?.let { "$it byte" }
                        )
                    }
                    else -> null
                }
            }
            return TaskItem(
                code = code,
                title = inner.str("title", "name", "subject"),
                employee = employee,
                status = inner.str("status", "state"),
                prompt = inner.str("prompt", "input", "request", "message"),
                result = resultObj?.str("text") ?: inner.str("result", "output", "answer", "response", "reply"),
                createdAt = inner.str("created_at", "created", "started_at"),
                updatedAt = inner.str("updated_at", "updated", "finished_at", "completed_at"),
                turns = turns,
                files = files.distinctBy { it.id ?: it.name }
            )
        }

        fun listFrom(root: Any?): List<TaskItem> =
            extractObjectList(root, "tasks", "data", "items").mapNotNull { fromMap(it) }
    }
}

/** Label status Bahasa Indonesia; status tak dikenal ditampilkan apa adanya. */
fun statusLabel(status: String?): String = when (status?.lowercase()) {
    null, "" -> "Tidak diketahui"
    "ready_proven" -> "Siap (terbukti)"
    "ready" -> "Siap (dilaporkan)"
    "idle" -> "Menunggu tugas"
    "busy" -> "Bekerja"
    "syncing" -> "Sinkronisasi"
    "swapping" -> "Ganti akun"
    "needs_account" -> "Perlu akun"
    "ready_reported" -> "Siap (dilaporkan)"
    "verifying" -> "Memverifikasi…"
    "working", "running", "in_progress" -> "Berjalan"
    "queued", "pending", "waiting" -> "Antre"
    "done", "completed", "success", "succeeded" -> "Selesai"
    "failed", "error" -> "Gagal"
    "cancelled", "canceled" -> "Dibatalkan"
    "needs_login" -> "Perlu login di PC"
    "checkpoint" -> "Perlu verifikasi di PC"
    "proxy_failed" -> "Proxy gagal"
    "limit_reached" -> "Kuota habis"
    "paused" -> "Dijeda"
    "offline", "server_offline" -> "Server offline"
    else -> status
}
