package id.redy.muse4ai.operator

import id.redy.muse4ai.operator.core.OPERATOR_TAB_LABELS
import id.redy.muse4ai.operator.core.StatusTone
import id.redy.muse4ai.operator.core.TaskFilter
import id.redy.muse4ai.operator.core.TaskItem
import id.redy.muse4ai.operator.core.avatarIndex
import id.redy.muse4ai.operator.core.initials
import id.redy.muse4ai.operator.core.statusTone
import id.redy.muse4ai.operator.core.taskMatchesFilter
import id.redy.muse4ai.operator.core.taskMatchesSearch
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class UiMappingTest {
    @Test fun statusToneMatchesWindowsPills() {
        assertEquals(StatusTone.OK, statusTone("ready_reported"))
        assertEquals(StatusTone.ACCENT, statusTone("running"))
        assertEquals(StatusTone.ATTENTION, statusTone("needs_login"))
        assertEquals(StatusTone.DANGER, statusTone("failed"))
        assertEquals(StatusTone.NEUTRAL, statusTone("cancelled"))
        assertEquals(StatusTone.NEUTRAL, statusTone(null))
    }

    @Test fun queueFiltersMatchWindows() {
        assertTrue(taskMatchesFilter("running", TaskFilter.OPEN))
        assertTrue(taskMatchesFilter("queued", TaskFilter.WAITING))
        assertTrue(taskMatchesFilter("done", TaskFilter.DONE))
        assertFalse(taskMatchesFilter("done", TaskFilter.FAILED))
        assertTrue(taskMatchesFilter("anything", TaskFilter.ALL))
    }

    @Test fun searchCoversCodeTitleEmployeePrompt() {
        val task = TaskItem(
            code = "V-0005", title = "Marker Baxter", employee = "Baxter",
            status = "done", prompt = "Balas persis", result = "OK",
            createdAt = null, updatedAt = null, turns = emptyList(), files = emptyList()
        )
        assertTrue(taskMatchesSearch(task, "v-0005"))
        assertTrue(taskMatchesSearch(task, "baxter"))
        assertTrue(taskMatchesSearch(task, "persis"))
        assertFalse(taskMatchesSearch(task, "pepper"))
    }

    @Test fun avatarAndInitialsAreStable() {
        assertEquals(avatarIndex("Baxter"), avatarIndex("baxter"))
        assertTrue(avatarIndex("Pepper") in 0..7)
        assertEquals("FT", initials("Frontend Tim Muse"))
        assertEquals("J", initials("Juno"))
        assertEquals("M", initials("  "))
    }

    @Test fun tabOrderFollowsWindows() {
        assertEquals(listOf("Karyawan", "Antrean", "Studio"), OPERATOR_TAB_LABELS)
    }
}
