package id.redy.muse4ai.operator

import id.redy.muse4ai.operator.core.AccountStatus
import id.redy.muse4ai.operator.core.Employee
import id.redy.muse4ai.operator.core.Json
import id.redy.muse4ai.operator.core.ServerStatus
import id.redy.muse4ai.operator.core.TaskItem
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class JsonModelsTest {

    @Test
    fun `json parse dan stringify roundtrip`() {
        val text = """{"a":1,"b":[true,null,"x\ny"],"c":{"d":"é"},"e":1.5e3}"""
        val parsed = Json.parse(text)
        val again = Json.parse(Json.stringify(parsed))
        assertEquals(parsed, again)
    }

    @Test
    fun `json rusak melempar parse exception`() {
        var threw = false
        try {
            Json.parse("{bukan json")
        } catch (e: Json.ParseException) {
            threw = true
        }
        assertTrue(threw)
        assertNull(Json.parseObjectOrNull("bukan json"))
        assertNull(Json.parseObjectOrNull(null))
    }

    @Test
    fun `employee list dari wrapper dan field ekstra`() {
        val root = Json.parse(
            """
            {"employees":[
              {"ref":"frontend-tim-muse","name":"Baxter","role":"Frontend",
               "status":"ready_reported","field_baru":{"apa":1}},
              {"id":"backend-tim-muse","name":"Pepper"},
              {"tanpa_ref":true}
            ],"total":3}
            """.trimIndent()
        )
        val employees = Employee.listFrom(root)
        assertEquals(2, employees.size)
        assertEquals("frontend-tim-muse", employees[0].ref)
        assertEquals("Baxter", employees[0].name)
        assertEquals("backend-tim-muse", employees[1].ref)
    }

    @Test
    fun `employee list dari array root`() {
        val employees = Employee.listFrom(Json.parse("""[{"slug":"juno","name":"Juno"}]"""))
        assertEquals(1, employees.size)
        assertEquals("juno", employees[0].ref)
    }

    @Test
    fun `server status defensif`() {
        val map = Json.parseObjectOrNull(
            """{"name":"PC Redy","version":"2.1.1","employee_count":5,
                "open_tasks":2,"running_tasks":1,
                "attention":["proxy P01 lambat",{"employee":"frontend-tim-muse","state":"needs_login","reason":"needs_login"}]}"""
        )!!
        val status = ServerStatus.fromMap(map)
        assertEquals("PC Redy", status.name)
        assertEquals(5, status.employeeCount)
        assertEquals(1, status.runningTasks)
        assertEquals(listOf("proxy P01 lambat", "frontend-tim-muse: needs_login"), status.attention)
    }

    @Test
    fun `account status tersanitasi`() {
        val accounts = AccountStatus.listFrom(
            Json.parse(
                """
                {"accounts":[{"employee":{"id":"em_1","handle":"frontend-tim-muse","name":"Frontend Tim Muse","status":"idle"},"account_alias":"Baxter",
                  "state":"ready","proof_level":"ready_reported",
                  "last_verified_at":"2026-12-20T06:26:00+07:00",
                  "proxy":{"label":"P01","health":"healthy"},
                  "quota":{"remaining_label":"5B tokens left"}}]}
                """.trimIndent()
            )
        )
        assertEquals(1, accounts.size)
        assertEquals("Baxter", accounts[0].alias)
        assertEquals("P01", accounts[0].proxyLabel)
        assertEquals("healthy", accounts[0].proxyHealth)
        assertEquals("5B tokens left", accounts[0].quotaLabel)
    }

    @Test
    fun `task detail dengan turns dan files`() {
        val map = Json.parseObjectOrNull(
            """
            {"task":{"id":"V-0007","title":"Cek marker",
             "employee":{"id":"em_1","handle":"frontend-tim-muse","name":"Frontend Tim Muse"},
             "status":"done","prompt":"Balas MARKER",
             "result":{"text":"MARKER","truncated":false,
               "files":[{"asset_id":"a1","name":"hasil.txt","mime":"text/plain","bytes":12,"kind":"file","download_url":"http://192.168.1.2:47821/v1/assets/a1/content?sig=x"}]},
             "turns":[{"no":1,"message":"Balas MARKER","status":"done",
               "answer":{"text":"MARKER","truncated":false},
               "files":[{"asset_id":"a1","name":"hasil.txt","bytes":12}]}],
             "field_masa_depan":[1,2,3]}}
            """.trimIndent()
        )!!
        val task = TaskItem.fromMap(map)!!
        assertEquals("V-0007", task.code)
        assertEquals("frontend-tim-muse", task.employee)
        assertEquals("MARKER", task.result)
        assertEquals(2, task.turns.size)
        assertEquals(1, task.files.size)
        assertEquals("a1", task.files[0].id)
        assertEquals("12 byte", task.files[0].sizeLabel)
        assertEquals("hasil.txt", task.files[0].name)
    }

    @Test
    fun `task tanpa kode diabaikan bukan crash`() {
        assertNull(TaskItem.fromMap(mapOf("title" to "tanpa kode")))
        assertTrue(TaskItem.listFrom(Json.parse("""{"tasks":[{"title":"x"}]}""")).isEmpty())
        assertTrue(TaskItem.listFrom(null).isEmpty())
        assertTrue(Employee.listFrom("bukan struktur").isEmpty())
    }
}
