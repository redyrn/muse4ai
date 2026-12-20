package id.redy.muse4ai.operator

import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import id.redy.muse4ai.operator.core.AccountStatus
import id.redy.muse4ai.operator.core.Employee
import id.redy.muse4ai.operator.core.QueueLogic
import id.redy.muse4ai.operator.core.QueuedTask
import id.redy.muse4ai.operator.core.ServerStatus
import id.redy.muse4ai.operator.core.TaskItem
import id.redy.muse4ai.operator.core.statusLabel
import id.redy.muse4ai.operator.data.ApiClient
import id.redy.muse4ai.operator.data.ApiException
import id.redy.muse4ai.operator.data.PollResult
import id.redy.muse4ai.operator.data.SecureStore
import id.redy.muse4ai.operator.data.Session
import id.redy.muse4ai.operator.data.enqueueQueueRetry
import id.redy.muse4ai.operator.data.sendQueuedTasks
import java.util.UUID
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            val dark = isSystemInDarkTheme()
            val scheme = if (dark) {
                darkColorScheme(primary = Color(0xFF8EC7F0))
            } else {
                lightColorScheme(primary = Color(0xFF123B5C))
            }
            MaterialTheme(colorScheme = scheme) {
                OperatorApp()
            }
        }
    }
}

private enum class Tab(val label: String) {
    HOME("Beranda"),
    TASKS("Task"),
    CREATE("Buat Task")
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
private fun OperatorApp() {
    val context = LocalContext.current
    val store = remember { SecureStore(context) }
    val api = remember { ApiClient(store) }
    val scope = rememberCoroutineScope()

    var session by remember { mutableStateOf(store.loadSession()) }
    var tab by remember { mutableStateOf(Tab.HOME) }
    var detailCode by remember { mutableStateOf<String?>(null) }
    var server by remember { mutableStateOf<ServerStatus?>(null) }
    var employees by remember { mutableStateOf<List<Employee>>(emptyList()) }
    var accounts by remember { mutableStateOf<List<AccountStatus>>(emptyList()) }
    var tasks by remember { mutableStateOf<List<TaskItem>>(emptyList()) }
    var queue by remember { mutableStateOf(store.loadQueue()) }
    var loading by remember { mutableStateOf(false) }
    var banner by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }

    val initialDraft = remember { store.loadDraft() }
    var draftEmployee by remember { mutableStateOf(initialDraft.first) }
    var draftTitle by remember { mutableStateOf(initialDraft.second) }
    var draftPrompt by remember { mutableStateOf(initialDraft.third) }

    fun handleError(e: ApiException) {
        if (e.sessionExpired) {
            store.clearSession()
            queue = emptyList()
            draftEmployee = null
            draftTitle = ""
            draftPrompt = ""
            session = null
            detailCode = null
            error = e.message
        } else {
            error = e.message
        }
    }

    suspend fun refreshAll() {
        if (store.loadSession() == null) return
        loading = true
        try {
            server = api.serverStatus()
            employees = api.employees()
            accounts = try {
                api.accountsStatus()
            } catch (e: ApiException) {
                if (e.sessionExpired) throw e
                emptyList()
            }
            tasks = api.tasks(limit = 50)
            queue = store.loadQueue()
            error = null
        } catch (e: ApiException) {
            handleError(e)
        } finally {
            loading = false
        }
    }

    suspend fun retryQueue(showResult: Boolean) {
        if (store.loadSession() == null) return
        loading = true
        try {
            val result = sendQueuedTasks(store, api)
            queue = store.loadQueue()
            if (showResult) {
                banner = when {
                    result.sent > 0 && result.remaining == 0 ->
                        "${result.sent} task antrean terkirim."
                    result.sent > 0 ->
                        "${result.sent} task terkirim, ${result.remaining} masih antre. " +
                            (result.errorMessage ?: "")
                    result.remaining > 0 ->
                        "Antrean belum terkirim: ${result.errorMessage ?: "server belum terjangkau"}"
                    else -> "Antrean kosong."
                }
            } else if (result.sent > 0) {
                banner = "${result.sent} task antrean terkirim."
            }
        } catch (e: ApiException) {
            handleError(e)
        } finally {
            loading = false
        }
    }

    // Saat app dibuka / baru pairing: coba kirim antrean, lalu muat data.
    LaunchedEffect(session?.deviceId) {
        if (session != null) {
            retryQueue(showResult = false)
            refreshAll()
        }
    }

    if (session == null) {
        PairingScreen(
            api = api,
            initialError = error,
            onPaired = { newSession ->
                store.saveSession(newSession)
                error = null
                banner = "Pairing berhasil. Selamat datang, operator."
                session = newSession
                tab = Tab.HOME
            }
        )
        return
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Muse4AI Operator") },
                actions = {
                    TextButton(onClick = {
                        scope.launch {
                            retryQueue(showResult = false)
                            refreshAll()
                        }
                    }) { Text("Muat ulang") }
                    TextButton(onClick = {
                        store.clearSession()
                        queue = emptyList()
                        draftEmployee = null
                        draftTitle = ""
                        draftPrompt = ""
                        session = null
                        detailCode = null
                        banner = null
                        error = "Sudah keluar. Token lokal dihapus; pairing ulang untuk masuk."
                    }) { Text("Keluar") }
                }
            )
        },
        bottomBar = {
            if (detailCode == null) {
                NavigationBar {
                    Tab.values().forEach { item ->
                        NavigationBarItem(
                            selected = tab == item,
                            onClick = { tab = item },
                            icon = { Text(item.label.first().toString()) },
                            label = { Text(item.label) }
                        )
                    }
                }
            }
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
        ) {
            if (loading) LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
            banner?.let { message ->
                InfoCard(message, isError = false) { banner = null }
            }
            error?.let { message ->
                InfoCard(message, isError = true) { error = null }
            }

            val openDetail = detailCode
            if (openDetail != null) {
                TaskDetailScreen(
                    code = openDetail,
                    api = api,
                    onBack = {
                        detailCode = null
                        scope.launch { refreshAll() }
                    },
                    onError = { e -> handleError(e) },
                    onBanner = { banner = it }
                )
            } else when (tab) {
                Tab.HOME -> HomeTab(
                    server = server,
                    employees = employees,
                    accounts = accounts,
                    queue = queue,
                    baseUrl = session?.baseUrl ?: "",
                    onEmployeeClick = { employee ->
                        draftEmployee = employee.ref
                        store.saveDraft(draftEmployee, draftTitle, draftPrompt)
                        tab = Tab.CREATE
                    },
                    onRetryQueue = { scope.launch { retryQueue(showResult = true); refreshAll() } }
                )
                Tab.TASKS -> TasksTab(
                    tasks = tasks,
                    onTaskClick = { detailCode = it }
                )
                Tab.CREATE -> CreateTab(
                    employees = employees,
                    selectedEmployee = draftEmployee,
                    title = draftTitle,
                    prompt = draftPrompt,
                    queueCount = queue.size,
                    sending = loading,
                    onEmployeeChange = {
                        draftEmployee = it
                        store.saveDraft(draftEmployee, draftTitle, draftPrompt)
                    },
                    onTitleChange = {
                        draftTitle = it
                        store.saveDraft(draftEmployee, draftTitle, draftPrompt)
                    },
                    onPromptChange = {
                        draftPrompt = it
                        store.saveDraft(draftEmployee, draftTitle, draftPrompt)
                    },
                    onSend = {
                        val employee = draftEmployee
                        val prompt = draftPrompt.trim()
                        if (employee == null) {
                            error = "Pilih employee dulu."
                        } else if (prompt.isEmpty()) {
                            error = "Prompt masih kosong."
                        } else {
                            val title = draftTitle.trim().ifBlank { null }
                            val requestId = UUID.randomUUID().toString()
                            val currentSession = session
                            scope.launch {
                                loading = true
                                // Simpan request_id + binding pairing sebelum request
                                // pertama; proses mati tidak membuat task dobel.
                                val pendingItem = QueuedTask(
                                    requestId = requestId,
                                    employee = employee,
                                    prompt = prompt,
                                    title = title,
                                    createdAtEpochMs = System.currentTimeMillis(),
                                    baseUrl = currentSession?.baseUrl,
                                    deviceId = currentSession?.deviceId
                                )
                                queue = QueueLogic.add(store.loadQueue(), pendingItem)
                                store.saveQueue(queue)
                                try {
                                    val created = api.createTask(employee, prompt, title, requestId)
                                    queue = QueueLogic.remove(store.loadQueue(), requestId)
                                    store.saveQueue(queue)
                                    draftPrompt = ""
                                    draftTitle = ""
                                    store.clearDraft()
                                    banner = "Task terkirim: ${created.code} " +
                                        "(${statusLabel(created.status)})."
                                    error = null
                                    tab = Tab.TASKS
                                    refreshAll()
                                } catch (e: ApiException) {
                                    if (e.isNetwork || e.httpStatus == 429 || (e.httpStatus ?: 0) in 500..599) {
                                        queue = store.loadQueue()
                                        enqueueQueueRetry(context)
                                        draftPrompt = ""
                                        draftTitle = ""
                                        store.clearDraft()
                                        banner = "Server tidak terjangkau. Task masuk antrean " +
                                            "offline dan akan dikirim ulang otomatis " +
                                            "(request_id tetap, tidak dobel)."
                                        error = null
                                    } else {
                                        queue = QueueLogic.remove(store.loadQueue(), requestId)
                                        store.saveQueue(queue)
                                        handleError(e)
                                    }
                                } finally {
                                    loading = false
                                }
                            }
                        }
                    }
                )
            }
        }
    }
}

@Composable
private fun InfoCard(message: String, isError: Boolean, onDismiss: () -> Unit) {
    Card(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 6.dp),
        colors = CardDefaults.cardColors(
            containerColor = if (isError) {
                MaterialTheme.colorScheme.errorContainer
            } else {
                MaterialTheme.colorScheme.primaryContainer
            }
        )
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 16.dp, top = 8.dp, bottom = 8.dp, end = 4.dp)
        ) {
            Text(message, modifier = Modifier.weight(1f))
            TextButton(onClick = onDismiss) { Text("Tutup") }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PairingScreen(
    api: ApiClient,
    initialError: String?,
    onPaired: (Session) -> Unit
) {
    val scope = rememberCoroutineScope()
    var baseUrl by remember { mutableStateOf("http://") }
    var userCode by remember { mutableStateOf("") }
    var deviceName by remember { mutableStateOf(Build.MODEL ?: "Android") }
    var status by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf(initialError) }
    var polling by remember { mutableStateOf(false) }
    var pollJob by remember { mutableStateOf<Job?>(null) }

    Scaffold(topBar = { TopAppBar(title = { Text("Pairing Muse4AI Operator") }) }) { padding ->
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            item {
                Text(
                    "Hubungkan HP ini ke Muse4AI di PC Redy. Login Muse tetap di PC; " +
                        "HP tidak menyimpan password/cookie Muse.",
                    style = MaterialTheme.typography.bodyMedium
                )
            }
            item {
                OutlinedTextField(
                    value = baseUrl,
                    onValueChange = { baseUrl = it },
                    label = { Text("Alamat server") },
                    placeholder = { Text("http://100.x.y.z:47821") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                    modifier = Modifier.fillMaxWidth()
                )
                Text(
                    "HTTP hanya boleh alamat Tailscale/LAN/loopback. HTTP publik ditolak.",
                    style = MaterialTheme.typography.bodySmall
                )
            }
            item {
                OutlinedTextField(
                    value = userCode,
                    onValueChange = { userCode = it },
                    label = { Text("Kode pairing dari PC") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(
                        capitalization = KeyboardCapitalization.Characters
                    ),
                    modifier = Modifier.fillMaxWidth()
                )
            }
            item {
                OutlinedTextField(
                    value = deviceName,
                    onValueChange = { deviceName = it },
                    label = { Text("Nama perangkat") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
            }
            error?.let { message ->
                item { InfoCard(message, isError = true) { error = null } }
            }
            status?.let { message ->
                item { Text(message, fontWeight = FontWeight.SemiBold) }
            }
            item {
                if (polling) {
                    LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                    Spacer(Modifier.height(8.dp))
                    OutlinedButton(
                        onClick = {
                            pollJob?.cancel()
                            polling = false
                            status = "Pairing dibatalkan."
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) { Text("Batalkan pairing") }
                } else {
                    Button(
                        onClick = {
                            if (userCode.isBlank()) {
                                error = "Kode pairing masih kosong. Ambil kode di Muse4AI PC."
                                return@Button
                            }
                            error = null
                            polling = true
                            status = "Menghubungi server…"
                            pollJob = scope.launch {
                                try {
                                    val (normalizedUrl, claim) =
                                        api.claim(baseUrl, userCode, deviceName)
                                    status = "Menunggu persetujuan di PC. Buka Muse4AI di PC " +
                                        "lalu setujui perangkat \"${deviceName.trim()}\"."
                                    val deadline = System.currentTimeMillis() +
                                        claim.expiresInSec * 1000L
                                    while (System.currentTimeMillis() < deadline) {
                                        delay(claim.intervalSec * 1000L)
                                        when (val result = api.pollToken(normalizedUrl, claim.deviceCode)) {
                                            is PollResult.Pending -> Unit
                                            is PollResult.Approved -> {
                                                polling = false
                                                onPaired(result.session)
                                                return@launch
                                            }
                                        }
                                    }
                                    polling = false
                                    status = null
                                    error = "Kode pairing kedaluwarsa sebelum disetujui. " +
                                        "Minta kode baru di PC lalu coba lagi."
                                } catch (e: CancellationException) {
                                    throw e
                                } catch (e: ApiException) {
                                    polling = false
                                    status = null
                                    error = e.message
                                }
                            }
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) { Text("Mulai pairing") }
                }
            }
        }
    }
}

@Composable
private fun HomeTab(
    server: ServerStatus?,
    employees: List<Employee>,
    accounts: List<AccountStatus>,
    queue: List<QueuedTask>,
    baseUrl: String,
    onEmployeeClick: (Employee) -> Unit,
    onRetryQueue: () -> Unit
) {
    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("Server", style = MaterialTheme.typography.titleMedium)
                    Text(server?.name ?: "Muse4AI PC")
                    Text("Alamat: $baseUrl", style = MaterialTheme.typography.bodySmall)
                    server?.version?.let { Text("Versi: $it", style = MaterialTheme.typography.bodySmall) }
                    val counts = listOfNotNull(
                        server?.employeeCount?.let { "$it employee" },
                        server?.runningTasks?.let { "$it berjalan" },
                        server?.openTasks?.let { "$it terbuka" }
                    )
                    if (counts.isNotEmpty()) Text(counts.joinToString(" • "))
                    if (server == null) {
                        Text("Status belum termuat. Tekan Muat ulang; bila PC mati, status offline itu jujur.")
                    }
                    server?.attention?.forEach { Text("Perhatian: $it") }
                }
            }
        }
        if (queue.isNotEmpty()) {
            item {
                Card(modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(
                            "Antrean offline: ${queue.size} task",
                            style = MaterialTheme.typography.titleMedium
                        )
                        queue.forEach { item ->
                            Text(
                                "• ${item.employee}: ${item.title ?: item.prompt.take(60)} " +
                                    "(percobaan ${item.attempts})",
                                style = MaterialTheme.typography.bodySmall
                            )
                        }
                        Button(onClick = onRetryQueue) { Text("Kirim ulang antrean") }
                    }
                }
            }
        }
        item { Text("Tim Muse", style = MaterialTheme.typography.titleLarge) }
        if (employees.isEmpty()) {
            item { Text("Employee belum termuat dari server.") }
        }
        items(employees, key = { it.ref }) { employee ->
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { onEmployeeClick(employee) }
            ) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(employee.name, style = MaterialTheme.typography.titleMedium)
                    employee.role?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
                    Text("Status: ${statusLabel(employee.status)}")
                    employee.description?.let {
                        Text(it, style = MaterialTheme.typography.bodySmall)
                    }
                    Text("Ketuk untuk buat task", style = MaterialTheme.typography.bodySmall)
                }
            }
        }
        if (accounts.isNotEmpty()) {
            item { Text("Status akun (tersanitasi)", style = MaterialTheme.typography.titleLarge) }
            items(accounts, key = { it.employee }) { account ->
                Card(modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(
                            account.alias ?: account.employee,
                            style = MaterialTheme.typography.titleMedium
                        )
                        Text("Status: ${statusLabel(account.state)}")
                        account.proofLevel?.let { Text("Bukti: $it", style = MaterialTheme.typography.bodySmall) }
                        account.lastVerifiedAt?.let {
                            Text("Terakhir terbukti: $it", style = MaterialTheme.typography.bodySmall)
                        }
                        val proxy = listOfNotNull(account.proxyLabel, account.proxyHealth)
                            .joinToString(" • ")
                        if (proxy.isNotBlank()) Text("Proxy: $proxy")
                        account.quotaLabel?.let { Text("Kuota: $it") }
                        account.attention?.let { Text("Perhatian: $it") }
                    }
                }
            }
        }
    }
}

@Composable
private fun TasksTab(tasks: List<TaskItem>, onTaskClick: (String) -> Unit) {
    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item { Text("Task tim", style = MaterialTheme.typography.titleLarge) }
        if (tasks.isEmpty()) {
            item { Text("Belum ada task, atau daftar belum termuat. Tekan Muat ulang.") }
        }
        items(tasks, key = { it.code }) { task ->
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { onTaskClick(task.code) }
            ) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(task.title ?: task.code, style = MaterialTheme.typography.titleMedium)
                    Text(
                        listOfNotNull(task.code, task.employee, statusLabel(task.status))
                            .joinToString(" • "),
                        style = MaterialTheme.typography.bodySmall
                    )
                    (task.prompt ?: task.result)?.let {
                        Text(it.take(160), style = MaterialTheme.typography.bodySmall)
                    }
                    task.updatedAt?.let {
                        Text("Diperbarui: $it", style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class, ExperimentalMaterial3Api::class)
@Composable
private fun CreateTab(
    employees: List<Employee>,
    selectedEmployee: String?,
    title: String,
    prompt: String,
    queueCount: Int,
    sending: Boolean,
    onEmployeeChange: (String) -> Unit,
    onTitleChange: (String) -> Unit,
    onPromptChange: (String) -> Unit,
    onSend: () -> Unit
) {
    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item { Text("Buat task", style = MaterialTheme.typography.titleLarge) }
        item {
            Text("Employee", fontWeight = FontWeight.SemiBold)
            if (employees.isEmpty()) {
                Text("Employee belum termuat. Tekan Muat ulang di Beranda.")
            } else {
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    employees.forEach { employee ->
                        FilterChip(
                            selected = selectedEmployee == employee.ref,
                            onClick = { onEmployeeChange(employee.ref) },
                            label = { Text(employee.name) }
                        )
                    }
                }
            }
        }
        item {
            OutlinedTextField(
                value = title,
                onValueChange = onTitleChange,
                label = { Text("Judul (opsional)") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
        }
        item {
            OutlinedTextField(
                value = prompt,
                onValueChange = onPromptChange,
                label = { Text("Prompt / perintah") },
                minLines = 5,
                modifier = Modifier.fillMaxWidth()
            )
            Text(
                "Draft tersimpan otomatis terenkripsi di HP.",
                style = MaterialTheme.typography.bodySmall
            )
        }
        if (queueCount > 0) {
            item { Text("Ada $queueCount task di antrean offline.") }
        }
        item {
            Button(
                onClick = onSend,
                enabled = !sending,
                modifier = Modifier.fillMaxWidth()
            ) { Text(if (sending) "Mengirim…" else "Kirim task") }
            Text(
                "Bila server tidak terjangkau, task masuk antrean offline " +
                    "dengan request_id tetap lalu dikirim ulang otomatis.",
                style = MaterialTheme.typography.bodySmall
            )
        }
    }
}

@Composable
private fun TaskDetailScreen(
    code: String,
    api: ApiClient,
    onBack: () -> Unit,
    onError: (ApiException) -> Unit,
    onBanner: (String) -> Unit
) {
    val scope = rememberCoroutineScope()
    var task by remember(code) { mutableStateOf<TaskItem?>(null) }
    var loading by remember(code) { mutableStateOf(false) }
    var followUp by remember(code) { mutableStateOf("") }

    suspend fun load() {
        loading = true
        try {
            task = api.taskDetail(code)
        } catch (e: ApiException) {
            onError(e)
        } finally {
            loading = false
        }
    }

    LaunchedEffect(code) { load() }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = onBack) { Text("Kembali") }
                OutlinedButton(onClick = { scope.launch { load() } }) { Text("Muat ulang") }
            }
        }
        if (loading) {
            item { LinearProgressIndicator(modifier = Modifier.fillMaxWidth()) }
        }
        val current = task
        if (current == null) {
            item { Text("Memuat detail task $code…") }
        } else {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(current.title ?: current.code, style = MaterialTheme.typography.titleLarge)
                    Text(
                        listOfNotNull(
                            current.code,
                            current.employee,
                            statusLabel(current.status)
                        ).joinToString(" • ")
                    )
                    current.createdAt?.let { Text("Dibuat: $it", style = MaterialTheme.typography.bodySmall) }
                    current.updatedAt?.let {
                        Text("Diperbarui: $it", style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
            current.prompt?.let { prompt ->
                item { DetailSection("Prompt", prompt) }
            }
            current.result?.let { result ->
                item { DetailSection("Hasil", result) }
            }
            if (current.turns.isNotEmpty()) {
                item { Text("Percakapan", style = MaterialTheme.typography.titleMedium) }
                items(current.turns) { turn ->
                    Card(modifier = Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(
                                listOfNotNull(turn.role, turn.at).joinToString(" • ")
                                    .ifBlank { "Turn" },
                                style = MaterialTheme.typography.bodySmall,
                                fontWeight = FontWeight.SemiBold
                            )
                            Text(turn.text)
                        }
                    }
                }
            }
            if (current.files.isNotEmpty()) {
                item {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("File hasil", style = MaterialTheme.typography.titleMedium)
                        current.files.forEach { file ->
                            Text(
                                "• ${file.name}" +
                                    (file.sizeLabel?.let { " ($it)" } ?: "")
                            )
                        }
                        Text(
                            "Unduh file belum termasuk kontrak MVP ini; file tetap di PC.",
                            style = MaterialTheme.typography.bodySmall
                        )
                    }
                }
            }
            item {
                OutlinedTextField(
                    value = followUp,
                    onValueChange = { followUp = it },
                    label = { Text("Follow-up ke task ini") },
                    minLines = 3,
                    modifier = Modifier.fillMaxWidth()
                )
                Spacer(Modifier.height(8.dp))
                Button(
                    onClick = {
                        val message = followUp.trim()
                        if (message.isEmpty()) return@Button
                        scope.launch {
                            loading = true
                            try {
                                api.followUp(code, message)
                                followUp = ""
                                onBanner("Follow-up terkirim ke $code.")
                                load()
                            } catch (e: ApiException) {
                                onError(e)
                            } finally {
                                loading = false
                            }
                        }
                    },
                    enabled = !loading,
                    modifier = Modifier.fillMaxWidth()
                ) { Text("Kirim follow-up") }
            }
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(
                        onClick = {
                            scope.launch {
                                loading = true
                                try {
                                    api.cancel(code)
                                    onBanner("Permintaan batal dikirim untuk $code.")
                                    load()
                                } catch (e: ApiException) {
                                    onError(e)
                                } finally {
                                    loading = false
                                }
                            }
                        },
                        enabled = !loading
                    ) { Text("Batalkan task") }
                    OutlinedButton(
                        onClick = {
                            scope.launch {
                                loading = true
                                try {
                                    api.rerun(code)
                                    onBanner("Task $code dijalankan ulang.")
                                    load()
                                } catch (e: ApiException) {
                                    onError(e)
                                } finally {
                                    loading = false
                                }
                            }
                        },
                        enabled = !loading
                    ) { Text("Jalankan ulang") }
                }
            }
        }
    }
}

@Composable
private fun DetailSection(title: String, body: String) {
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium)
            Text(body)
        }
    }
}
