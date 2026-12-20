package id.redy.muse4ai.operator

import id.redy.muse4ai.operator.core.QueueLogic
import id.redy.muse4ai.operator.core.QueuedTask
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class QueueLogicTest {

    private fun item(requestId: String, prompt: String = "halo") = QueuedTask(
        requestId = requestId,
        employee = "frontend-tim-muse",
        prompt = prompt,
        title = "Judul",
        createdAtEpochMs = 1_700_000_000_000L
    )

    @Test
    fun `tambah tidak menduplikasi request id`() {
        var queue = QueueLogic.add(emptyList(), item("req-1"))
        queue = QueueLogic.add(queue, item("req-1", prompt = "versi lain"))
        assertEquals(1, queue.size)
        assertEquals("halo", queue[0].prompt)
        queue = QueueLogic.add(queue, item("req-2"))
        assertEquals(2, queue.size)
    }

    @Test
    fun `hapus dan tandai percobaan`() {
        var queue = listOf(item("req-1"), item("req-2"))
        queue = QueueLogic.markAttempt(queue, "req-1")
        assertEquals(1, queue[0].attempts)
        assertEquals(0, queue[1].attempts)
        queue = QueueLogic.remove(queue, "req-1")
        assertEquals(listOf("req-2"), queue.map { it.requestId })
    }

    @Test
    fun `serialize deserialize roundtrip request id tetap`() {
        val queue = listOf(item("req-1"), item("req-2", prompt = "baris1\nbaris2 \"kutip\""))
        val restored = QueueLogic.deserialize(QueueLogic.serialize(queue))
        assertEquals(queue, restored)
    }

    @Test
    fun `data rusak jadi antrean kosong`() {
        assertTrue(QueueLogic.deserialize(null).isEmpty())
        assertTrue(QueueLogic.deserialize("").isEmpty())
        assertTrue(QueueLogic.deserialize("{rusak").isEmpty())
        assertTrue(QueueLogic.deserialize("""[{"tanpa":"field"}]""").isEmpty())
    }

    @Test
    fun `deserialize membuang duplikat request id`() {
        val text = """
            [{"request_id":"r1","employee":"a","prompt":"satu"},
             {"request_id":"r1","employee":"a","prompt":"dua"}]
        """.trimIndent()
        val queue = QueueLogic.deserialize(text)
        assertEquals(1, queue.size)
        assertEquals("satu", queue[0].prompt)
    }
}
