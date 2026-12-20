package id.redy.muse4ai.operator.core

/** Pemetaan visual Windows -> Android: tone status, filter antrean, avatar. */

enum class StatusTone { OK, ACCENT, ATTENTION, DANGER, NEUTRAL }

fun statusTone(status: String?): StatusTone = when (status?.lowercase()) {
    "ready", "ready_reported", "ready_proven", "idle", "done", "completed",
    "success", "succeeded", "healthy", "online" -> StatusTone.OK
    "busy", "working", "running", "in_progress", "syncing", "swapping",
    "verifying", "generating" -> StatusTone.ACCENT
    "queued", "pending", "waiting", "waiting_account", "needs_account",
    "needs_login", "checkpoint", "limit_reached", "paused",
    "needs_review" -> StatusTone.ATTENTION
    "failed", "error", "proxy_failed", "offline", "server_offline" ->
        StatusTone.DANGER
    else -> StatusTone.NEUTRAL
}

enum class TaskFilter(val label: String) {
    ALL("Semua"),
    OPEN("Berjalan"),
    WAITING("Antre"),
    DONE("Selesai"),
    FAILED("Gagal"),
    CANCELLED("Dibatalkan")
}

fun taskMatchesFilter(status: String?, filter: TaskFilter): Boolean {
    val s = status?.lowercase().orEmpty()
    return when (filter) {
        TaskFilter.ALL -> true
        TaskFilter.OPEN -> s in setOf("running", "working", "in_progress", "waiting_account")
        TaskFilter.WAITING -> s in setOf("queued", "pending", "waiting")
        TaskFilter.DONE -> s in setOf("done", "completed", "success", "succeeded")
        TaskFilter.FAILED -> s in setOf("failed", "error")
        TaskFilter.CANCELLED -> s in setOf("cancelled", "canceled")
    }
}

fun taskMatchesSearch(task: TaskItem, query: String): Boolean {
    val q = query.trim().lowercase()
    if (q.isEmpty()) return true
    return listOfNotNull(task.code, task.title, task.employee, task.prompt, task.result)
        .any { it.lowercase().contains(q) }
}

/** Indeks avatar pastel deterministik, meniru 8 avatar bawaan Windows. */
fun avatarIndex(seed: String): Int =
    ((seed.lowercase().hashCode() % 8) + 8) % 8

fun initials(name: String): String {
    val parts = name.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
    if (parts.isEmpty()) return "M"
    val first = parts.first().first().uppercaseChar()
    val second = parts.getOrNull(1)?.firstOrNull()?.uppercaseChar()
    return if (second == null) first.toString() else "$first$second"
}

/** Urutan tab operator mengikuti urutan menu Windows yang relevan. */
val OPERATOR_TAB_LABELS = listOf("Karyawan", "Antrean", "Studio")
