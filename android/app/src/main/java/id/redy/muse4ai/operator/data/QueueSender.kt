package id.redy.muse4ai.operator.data

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import id.redy.muse4ai.operator.core.QueueLogic
import java.util.concurrent.TimeUnit

data class QueueSendResult(
    val sent: Int,
    val remaining: Int,
    val errorMessage: String?
)

/**
 * Kirim antrean offline satu per satu dengan request_id tetap.
 * Berhenti pada kegagalan pertama (jaringan/server) supaya urutan terjaga
 * dan tidak membakar percobaan; sisa tetap di antrean.
 */
suspend fun sendQueuedTasks(store: SecureStore, api: ApiClient): QueueSendResult {
    var queue = store.loadQueue()
    if (queue.isEmpty()) return QueueSendResult(0, 0, null)
    val session = store.loadSession()
        ?: return QueueSendResult(0, queue.size, "Belum pairing; antrean menunggu pairing.")
    var sent = 0
    while (queue.isNotEmpty()) {
        val item = queue.first()
        if (item.baseUrl != session.baseUrl || item.deviceId != session.deviceId) {
            return QueueSendResult(sent, queue.size, "Antrean terikat server/perangkat pairing sebelumnya; tidak dikirim ke pairing ini.")
        }
        try {
            api.createTask(item.employee, item.prompt, item.title, item.requestId)
        } catch (e: ApiException) {
            if (e.sessionExpired) {
                store.clearSession()
                return QueueSendResult(sent, queue.size, e.message)
            }
            queue = QueueLogic.markAttempt(queue, item.requestId)
            store.saveQueue(queue)
            return QueueSendResult(sent, queue.size, e.message)
        }
        sent++
        queue = QueueLogic.remove(queue, item.requestId)
        store.saveQueue(queue)
    }
    return QueueSendResult(sent, 0, null)
}

/** Jadwalkan percobaan kirim antrean saat jaringan tersedia (WorkManager). */
fun enqueueQueueRetry(context: Context) {
    val request = OneTimeWorkRequestBuilder<QueueRetryWorker>()
        .setConstraints(
            Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
        )
        .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
        .build()
    WorkManager.getInstance(context.applicationContext).enqueueUniqueWork(
        QueueRetryWorker.UNIQUE_NAME,
        ExistingWorkPolicy.KEEP,
        request
    )
}

class QueueRetryWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val store = SecureStore(applicationContext)
        if (store.loadQueue().isEmpty()) return Result.success()
        if (store.loadSession() == null) return Result.success()
        val result = sendQueuedTasks(store, ApiClient(store))
        return when {
            result.remaining == 0 -> Result.success()
            runAttemptCount >= 5 -> Result.retry() // WorkManager backoff; antrean tetap tersimpan
            else -> Result.retry()
        }
    }

    companion object {
        const val UNIQUE_NAME = "muse4ai-operator-queue-retry"
    }
}
