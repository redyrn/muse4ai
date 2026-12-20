package id.redy.muse4ai.operator

import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.Typography
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import id.redy.muse4ai.operator.core.AccountStatus
import id.redy.muse4ai.operator.core.Employee
import id.redy.muse4ai.operator.core.OPERATOR_TAB_LABELS
import id.redy.muse4ai.operator.core.QueueLogic
import id.redy.muse4ai.operator.core.QueuedTask
import id.redy.muse4ai.operator.core.ServerStatus
import id.redy.muse4ai.operator.core.StatusTone
import id.redy.muse4ai.operator.core.TaskFilter
import id.redy.muse4ai.operator.core.TaskItem
import id.redy.muse4ai.operator.core.UpdateCore
import id.redy.muse4ai.operator.core.avatarIndex
import id.redy.muse4ai.operator.core.initials
import id.redy.muse4ai.operator.core.statusLabel
import id.redy.muse4ai.operator.core.statusTone
import id.redy.muse4ai.operator.core.taskMatchesFilter
import id.redy.muse4ai.operator.core.taskMatchesSearch
import id.redy.muse4ai.operator.data.ApiClient
import id.redy.muse4ai.operator.data.ApiException
import id.redy.muse4ai.operator.data.PollResult
import id.redy.muse4ai.operator.data.SecureStore
import id.redy.muse4ai.operator.data.Session
import id.redy.muse4ai.operator.data.UpdateClient
import id.redy.muse4ai.operator.data.UpdateException
import id.redy.muse4ai.operator.data.canInstallPackages
import id.redy.muse4ai.operator.data.openApkInstaller
import id.redy.muse4ai.operator.data.openReleasePage
import id.redy.muse4ai.operator.data.unknownAppsSettingsIntent
import id.redy.muse4ai.operator.data.enqueueQueueRetry
import id.redy.muse4ai.operator.data.sendQueuedTasks
import java.io.File
import java.util.UUID
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * UI/UX Android disamakan dengan Windows Muse4AI (desktop/src/renderer):
 * canvas krem hangat, kartu kaca putih radius 24/16, tombol pill hitam,
 * status pill lembut, avatar bulat, judul 28 + subjudul hitungan,
 * segmented Tim/Akun, filter pill Antrean, baris tugas berkode mono.
 * Fungsi dan batas operator tidak berubah.
 */
private object Win {
    val Canvas = Color(0xFFF7F4EE)
    val CanvasDeep = Color(0xFFEFE9DF)
    val Surface = Color(0xFFFBF9F5)
    val Glass = Color(0xA3FFFFFF)
    val GlassStrong = Color(0xD6FFFFFF)
    val Ink = Color(0xFF1A1814)
    val Ink2 = Color(0xFF5F5A52)
    val Ink3 = Color(0xFF6E695F)
    val Line = Color(0x141A1814)
    val LineStrong = Color(0x241A1814)
    val Accent = Color(0xFF2E63E6)
    val AccentSoft = Color(0x1F2E63E6)
    val AccentInk = Color(0xFF1A50D7)
    val Ok = Color(0xFF3F8F6B)
    val OkSoft = Color(0x243F8F6B)
    val OkInk = Color(0xFF2D664D)
    val Attention = Color(0xFFC98A1B)
    val AttentionSoft = Color(0x26C98A1B)
    val AttentionInk = Color(0xFF7A5310)
    val Danger = Color(0xFFC34037)
    val DangerSoft = Color(0x21C8463D)
    val DangerInk = Color(0xFFA2352E)
    val Neutral = Color(0xFF9A948A)
    val NeutralSoft = Color(0x299A948A)
    val OnInk = Color(0xFFF7F4EE)
}

private val AvatarPastels = listOf(
    Color(0xFFDCE9F7), Color(0xFFE4E7F2), Color(0xFFDDF0E6), Color(0xFFF7E8C8),
    Color(0xFFF3DDE3), Color(0xFFE7DEF5), Color(0xFFD8EDF0), Color(0xFFF5E3D3)
)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme(
                colorScheme = lightColorScheme(
                    primary = Win.Ink, onPrimary = Win.OnInk,
                    secondary = Win.Accent, onSecondary = Color.White,
                    background = Win.Canvas, onBackground = Win.Ink,
                    surface = Win.Surface, onSurface = Win.Ink,
                    surfaceVariant = Win.CanvasDeep, onSurfaceVariant = Win.Ink2,
                    outline = Win.LineStrong, error = Win.Danger,
                    errorContainer = Win.DangerSoft, onErrorContainer = Win.DangerInk,
                    primaryContainer = Win.AccentSoft, onPrimaryContainer = Win.AccentInk
                ),
                typography = Typography(
                    headlineLarge = TextStyle(fontSize = 28.sp, fontWeight = FontWeight.SemiBold, letterSpacing = (-0.5).sp),
                    headlineMedium = TextStyle(fontSize = 20.sp, fontWeight = FontWeight.SemiBold),
                    titleMedium = TextStyle(fontSize = 16.sp, fontWeight = FontWeight.SemiBold),
                    bodyLarge = TextStyle(fontSize = 16.sp),
                    bodyMedium = TextStyle(fontSize = 14.sp, lineHeight = 20.sp),
                    bodySmall = TextStyle(fontSize = 13.sp, lineHeight = 18.sp),
                    labelSmall = TextStyle(fontSize = 12.sp, fontWeight = FontWeight.Medium)
                )
            ) {
                OperatorApp()
            }
        }
    }
}

private enum class Tab(val icon: String) {
    EMPLOYEES("▦"), QUEUE("◷"), STUDIO("⌂");
    val label: String get() = OPERATOR_TAB_LABELS[ordinal]
}

@Composable
private fun CanvasBackground(content: @Composable () -> Unit) {
    Box(Modifier.fillMaxSize().background(Win.Canvas)) {
        Canvas(Modifier.fillMaxSize()) {
            drawCircle(
                brush = Brush.radialGradient(
                    listOf(Color.White.copy(alpha = 0.9f), Color.Transparent),
                    center = Offset(size.width * 0.12f, size.height * 0.08f),
                    radius = size.width * 0.75f
                ),
                radius = size.width * 0.75f,
                center = Offset(size.width * 0.12f, size.height * 0.08f)
            )
            drawCircle(
                brush = Brush.radialGradient(
                    listOf(Color(0xFFE7EEF7).copy(alpha = 0.75f), Color.Transparent),
                    center = Offset(size.width * 0.88f, size.height * 0.18f),
                    radius = size.width * 0.8f
                ),
                radius = size.width * 0.8f,
                center = Offset(size.width * 0.88f, size.height * 0.18f)
            )
            drawCircle(
                brush = Brush.radialGradient(
                    listOf(Color(0xFFEFE6D8).copy(alpha = 0.8f), Color.Transparent),
                    center = Offset(size.width * 0.7f, size.height * 0.95f),
                    radius = size.width * 0.85f
                ),
                radius = size.width * 0.85f,
                center = Offset(size.width * 0.7f, size.height * 0.95f)
            )
        }
        content()
    }
}

@Composable
private fun GlassCard(
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
    contentPadding: PaddingValues = PaddingValues(16.dp),
    content: @Composable () -> Unit
) {
    val shape = RoundedCornerShape(24.dp)
    var m = modifier
        .shadow(6.dp, shape, ambientColor = Win.Ink.copy(alpha = 0.08f), spotColor = Win.Ink.copy(alpha = 0.08f))
        .clip(shape)
        .background(Win.Glass)
        .border(1.dp, Color.White.copy(alpha = 0.85f), shape)
    if (onClick != null) m = m.clickable(onClick = onClick)
    Box(m.padding(contentPadding)) { content() }
}

@Composable
private fun StatusPill(status: String?, label: String = statusLabel(status)) {
    val tone = statusTone(status)
    val (bg, fg, dot) = when (tone) {
        StatusTone.OK -> Triple(Win.OkSoft, Win.OkInk, Win.Ok)
        StatusTone.ACCENT -> Triple(Win.AccentSoft, Win.AccentInk, Win.Accent)
        StatusTone.ATTENTION -> Triple(Win.AttentionSoft, Win.AttentionInk, Win.Attention)
        StatusTone.DANGER -> Triple(Win.DangerSoft, Win.DangerInk, Win.Danger)
        StatusTone.NEUTRAL -> Triple(Win.NeutralSoft, Win.Ink2, Win.Neutral)
    }
    Row(
        modifier = Modifier.clip(CircleShape).background(bg).padding(horizontal = 10.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        Box(Modifier.size(6.dp).clip(CircleShape).background(dot))
        Text(label, color = fg, fontSize = 12.sp, fontWeight = FontWeight.Medium, maxLines = 1)
    }
}

@Composable
private fun Avatar(name: String, size: Int = 48, status: String? = null) {
    Box {
        Box(
            modifier = Modifier.size(size.dp).clip(CircleShape)
                .background(AvatarPastels[avatarIndex(name)])
                .border(1.dp, Win.Line, CircleShape),
            contentAlignment = Alignment.Center
        ) {
            Text(initials(name), color = Win.Ink, fontWeight = FontWeight.SemiBold, fontSize = (size / 3).sp)
        }
        if (status != null) {
            val dot = when (statusTone(status)) {
                StatusTone.OK -> Win.Ok
                StatusTone.ACCENT -> Win.Accent
                StatusTone.ATTENTION -> Win.Attention
                StatusTone.DANGER -> Win.Danger
                StatusTone.NEUTRAL -> Win.Neutral
            }
            Box(
                Modifier.align(Alignment.BottomEnd).size(12.dp).clip(CircleShape)
                    .background(dot).border(2.dp, Win.Surface, CircleShape)
            )
        }
    }
}

@Composable
private fun SectionTitle(title: String, sub: String? = null, action: @Composable (() -> Unit)? = null) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Bottom) {
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.headlineLarge, color = Win.Ink)
            if (sub != null) Text(sub, color = Win.Ink2, fontSize = 14.sp)
        }
        action?.invoke()
    }
}

@Composable
private fun PrimaryPill(text: String, enabled: Boolean = true, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Button(
        onClick = onClick, enabled = enabled, modifier = modifier.height(48.dp),
        shape = CircleShape,
        colors = ButtonDefaults.buttonColors(containerColor = Win.Ink, contentColor = Win.OnInk)
    ) { Text(text, fontWeight = FontWeight.Medium, fontSize = 15.sp) }
}

@Composable
private fun SecondaryPill(text: String, enabled: Boolean = true, danger: Boolean = false, onClick: () -> Unit) {
    OutlinedButton(
        onClick = onClick, enabled = enabled, modifier = Modifier.height(44.dp),
        shape = CircleShape,
        colors = ButtonDefaults.outlinedButtonColors(
            containerColor = Win.Glass,
            contentColor = if (danger) Win.DangerInk else Win.Ink
        ),
        border = androidx.compose.foundation.BorderStroke(1.dp, Win.LineStrong)
    ) { Text(text, fontWeight = FontWeight.Medium) }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun WinField(
    label: String,
    value: String,
    onValueChange: (String) -> Unit,
    hint: String? = null,
    placeholder: String? = null,
    singleLine: Boolean = true,
    minLines: Int = 1,
    mono: Boolean = false,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default
) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(label, fontSize = 13.sp, fontWeight = FontWeight.Medium, color = Win.Ink)
        OutlinedTextField(
            value = value, onValueChange = onValueChange,
            placeholder = placeholder?.let { { Text(it, color = Win.Ink3) } },
            singleLine = singleLine, minLines = minLines,
            keyboardOptions = keyboardOptions,
            shape = RoundedCornerShape(12.dp),
            textStyle = TextStyle(
                fontSize = 15.sp, color = Win.Ink,
                fontFamily = if (mono) FontFamily.Monospace else FontFamily.Default
            ),
            colors = OutlinedTextFieldDefaults.colors(
                focusedContainerColor = Win.Surface, unfocusedContainerColor = Win.Surface,
                focusedBorderColor = Win.Accent, unfocusedBorderColor = Win.LineStrong,
                cursorColor = Win.Accent
            ),
            modifier = Modifier.fillMaxWidth()
        )
        if (hint != null) Text(hint, fontSize = 13.sp, color = Win.Ink2)
    }
}

@Composable
private fun Segmented(options: List<String>, selectedIndex: Int, onSelect: (Int) -> Unit) {
    Row(
        Modifier.clip(CircleShape).background(Win.Ink.copy(alpha = 0.05f)).padding(4.dp),
        horizontalArrangement = Arrangement.spacedBy(2.dp)
    ) {
        options.forEachIndexed { i, label ->
            val on = i == selectedIndex
            Box(
                Modifier.clip(CircleShape)
                    .background(if (on) Win.Surface else Color.Transparent)
                    .semantics { role = Role.Tab; selected = on }
                    .clickable { onSelect(i) }
                    .padding(horizontal = 16.dp, vertical = 8.dp)
            ) {
                Text(label, fontSize = 14.sp, fontWeight = FontWeight.Medium,
                    color = if (on) Win.Ink else Win.Ink2)
            }
        }
    }
}

@Composable
private fun EmptyState(icon: String, title: String, body: String? = null, action: @Composable (() -> Unit)? = null) {
    Column(
        Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 48.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Box(
            Modifier.size(56.dp).clip(CircleShape).background(Win.Surface)
                .shadow(2.dp, CircleShape),
            contentAlignment = Alignment.Center
        ) { Text(icon, fontSize = 24.sp, color = Win.Ink2) }
        Text(title, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = Win.Ink)
        if (body != null) Text(body, fontSize = 14.sp, color = Win.Ink2)
        action?.invoke()
    }
}

@Composable
private fun InfoBand(message: String, isError: Boolean, onDismiss: () -> Unit) {
    val accent = if (isError) Win.Danger else Win.Accent
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp)
            .clip(RoundedCornerShape(16.dp)).background(Win.Glass)
            .border(1.dp, Color.White.copy(alpha = 0.85f), RoundedCornerShape(16.dp))
            .padding(start = 4.dp)
    ) {
        Box(Modifier.width(4.dp).height(44.dp).clip(RoundedCornerShape(2.dp)).background(accent))
        Row(
            Modifier.weight(1f).padding(start = 12.dp, top = 8.dp, bottom = 8.dp, end = 4.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(message, Modifier.weight(1f), fontSize = 14.sp, color = Win.Ink)
            TextButton(onClick = onDismiss) { Text("Tutup", color = Win.Ink2) }
        }
    }
}

@Composable
private fun Line(label: String, value: String, valueColor: Color = Win.Ink) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(label, Modifier.width(76.dp), fontSize = 13.sp, color = Win.Ink2)
        Text(value, Modifier.weight(1f), fontSize = 13.sp, color = valueColor,
            maxLines = 2, overflow = TextOverflow.Ellipsis)
    }
}


// ---------- Update langsung dari rilis fork GitHub ----------

private enum class UpdatePhase { IDLE, CHECKING, DOWNLOADING, READY, DOWNLOADED, ERROR }

/**
 * State kartu update di-hoist ke OperatorApp supaya unduhan tidak batal
 * saat pindah tab / selesai pairing. Pairing dan data tidak pernah
 * dihapus oleh alur update; install menimpa aplikasi yang sama.
 */
private class UpdateUiState {
    var phase by mutableStateOf(UpdatePhase.IDLE)
    var manifest by mutableStateOf<UpdateCore.Manifest?>(null)
    var decision by mutableStateOf<UpdateCore.Decision?>(null)
    var status by mutableStateOf<String?>(null)
    var downloadedBytes by mutableLongStateOf(0L)
    var totalBytes by mutableLongStateOf(0L)
    var downloadedPath by mutableStateOf<String?>(null)
    var needsInstallPermission by mutableStateOf(false)
    val busy: Boolean get() = phase == UpdatePhase.CHECKING || phase == UpdatePhase.DOWNLOADING
}

private fun formatMegabytes(bytes: Long): String =
    String.format(java.util.Locale.US, "%.1f MB", bytes / (1024.0 * 1024.0))

@Composable
private fun UpdateCard(
    state: UpdateUiState,
    onCheck: () -> Unit,
    onDownloadAndInstall: () -> Unit,
    onInstallDownloaded: () -> Unit,
    onOpenInstallPermission: () -> Unit,
    onOpenReleasePage: (String) -> Unit
) {
    val asset = state.manifest?.android
    val pillStatus: String
    val pillLabel: String
    when {
        state.phase == UpdatePhase.CHECKING -> { pillStatus = "verifying"; pillLabel = "Memeriksa…" }
        state.phase == UpdatePhase.DOWNLOADING -> { pillStatus = "working"; pillLabel = "Mengunduh…" }
        state.phase == UpdatePhase.ERROR -> { pillStatus = "error"; pillLabel = "Gagal" }
        state.phase == UpdatePhase.DOWNLOADED -> { pillStatus = "ready"; pillLabel = "Siap pasang" }
        state.decision == UpdateCore.Decision.UPDATE_AVAILABLE -> {
            pillStatus = "waiting"; pillLabel = "Update tersedia"
        }
        state.decision == UpdateCore.Decision.UP_TO_DATE -> {
            pillStatus = "ready"; pillLabel = "Terbaru"
        }
        state.decision != null -> { pillStatus = "waiting"; pillLabel = "Perhatian" }
        else -> { pillStatus = "unknown"; pillLabel = "Belum dicek" }
    }
    GlassCard(contentPadding = PaddingValues(horizontal = 16.dp, vertical = 14.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Update aplikasi", fontSize = 16.sp,
                        fontWeight = FontWeight.SemiBold, color = Win.Ink)
                    Text(
                        "Versi sekarang ${BuildConfig.VERSION_NAME} " +
                            "(${BuildConfig.VERSION_CODE}) · fork redyrn/muse4ai",
                        fontSize = 12.sp, color = Win.Ink2
                    )
                }
                StatusPill(pillStatus, pillLabel)
            }
            if (asset != null && state.decision == UpdateCore.Decision.UPDATE_AVAILABLE) {
                val datePart = state.manifest?.date?.let { " · $it" } ?: ""
                Text(
                    "Versi terbaru ${asset.version} (${asset.versionCode})$datePart · " +
                        formatMegabytes(asset.bytes),
                    fontSize = 13.sp, fontWeight = FontWeight.Medium, color = Win.Ink
                )
            }
            state.manifest?.notes?.forEach { note ->
                Text("• $note", fontSize = 13.sp, color = Win.Ink2)
            }
            if (state.phase == UpdatePhase.DOWNLOADING) {
                val fraction = if (state.totalBytes > 0) {
                    (state.downloadedBytes.toFloat() / state.totalBytes).coerceIn(0f, 1f)
                } else 0f
                LinearProgressIndicator(
                    progress = { fraction },
                    modifier = Modifier.fillMaxWidth(),
                    color = Win.Accent, trackColor = Win.AccentSoft
                )
                Text(
                    "Mengunduh ${formatMegabytes(state.downloadedBytes)} dari " +
                        "${formatMegabytes(state.totalBytes)} " +
                        "(${(fraction * 100).toInt()}%)…",
                    fontSize = 13.sp, color = Win.Ink2
                )
            }
            state.status?.let { message ->
                Text(
                    message, fontSize = 13.sp,
                    color = if (state.phase == UpdatePhase.ERROR) Win.DangerInk else Win.Ink2
                )
            }
            if (state.needsInstallPermission) {
                Text(
                    "Android belum mengizinkan aplikasi ini memasang APK. " +
                        "Izinkan dulu di Settings, lalu kembali dan tekan Pasang sekarang.",
                    fontSize = 13.sp, color = Win.AttentionInk
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                SecondaryPill("Cek Update", enabled = !state.busy, onClick = onCheck)
                when {
                    state.phase == UpdatePhase.DOWNLOADED ->
                        PrimaryPill("Pasang sekarang", modifier = Modifier.weight(1f),
                            onClick = onInstallDownloaded)
                    state.decision == UpdateCore.Decision.UPDATE_AVAILABLE ->
                        PrimaryPill("Unduh & pasang", enabled = !state.busy,
                            modifier = Modifier.weight(1f), onClick = onDownloadAndInstall)
                }
            }
            if (state.needsInstallPermission) {
                SecondaryPill("Izinkan pasang aplikasi", onClick = onOpenInstallPermission)
            }
            state.manifest?.pageUrl?.let { page ->
                TextButton(onClick = { onOpenReleasePage(page) }) {
                    Text("Buka halaman rilis", color = Win.AccentInk, fontSize = 13.sp)
                }
            }
            Text(
                "APK hanya dari rilis GitHub fork dan diverifikasi ukuran + " +
                    "SHA-256 sebelum installer dibuka. Update menimpa aplikasi; " +
                    "pairing dan data tetap.",
                fontSize = 12.sp, color = Win.Ink3
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun OperatorApp() {
    val context = LocalContext.current
    val store = remember { SecureStore(context) }
    val api = remember { ApiClient(store) }
    val scope = rememberCoroutineScope()
    val updateClient = remember { UpdateClient(context) }
    val updateState = remember { UpdateUiState() }

    fun tryInstallDownloaded() {
        val path = updateState.downloadedPath
        val file = path?.let { File(it) }
        if (file == null || !file.exists()) {
            updateState.phase = UpdatePhase.ERROR
            updateState.status = "File APK hasil unduhan tidak ditemukan. Cek Update lalu unduh lagi."
            return
        }
        if (!canInstallPackages(context)) {
            updateState.needsInstallPermission = true
            updateState.status = "APK terverifikasi siap. Beri izin pasang aplikasi dulu, " +
                "lalu tekan Pasang sekarang."
            return
        }
        updateState.needsInstallPermission = false
        try {
            openApkInstaller(context, file)
            updateState.status = "Installer Android dibuka. Selesaikan pemasangan di sana; " +
                "pairing dan data tetap."
        } catch (e: UpdateException) {
            updateState.phase = UpdatePhase.ERROR
            updateState.status = e.message
        }
    }

    fun checkUpdate() {
        if (updateState.busy) return
        updateState.phase = UpdatePhase.CHECKING
        updateState.status = "Memeriksa rilis terbaru di GitHub fork…"
        scope.launch {
            try {
                val manifest = updateClient.fetchManifest()
                val decision = UpdateCore.evaluate(
                    manifest, BuildConfig.VERSION_NAME, BuildConfig.VERSION_CODE
                )
                updateState.manifest = manifest
                updateState.decision = decision
                updateState.downloadedPath = null
                updateState.needsInstallPermission = false
                when (decision) {
                    UpdateCore.Decision.UPDATE_AVAILABLE -> {
                        updateState.phase = UpdatePhase.READY
                        updateState.status =
                            "Update ${manifest.android?.version} tersedia. " +
                                "Tekan Unduh & pasang."
                    }
                    UpdateCore.Decision.UP_TO_DATE -> {
                        updateState.phase = UpdatePhase.IDLE
                        updateState.status =
                            "Sudah versi terbaru (${BuildConfig.VERSION_NAME})."
                    }
                    UpdateCore.Decision.MISSING_ASSET -> {
                        updateState.phase = UpdatePhase.IDLE
                        updateState.status = "Rilis terbaru belum menyertakan APK Android."
                    }
                    UpdateCore.Decision.DOWNGRADE_BLOCKED -> {
                        updateState.phase = UpdatePhase.IDLE
                        updateState.status =
                            "Rilis di GitHub lebih lama/tidak konsisten dari versi " +
                                "terpasang; downgrade ditolak demi keamanan data."
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: UpdateException) {
                updateState.phase = UpdatePhase.ERROR
                updateState.status = e.message
            }
        }
    }

    fun downloadAndInstallUpdate() {
        val asset = updateState.manifest?.android ?: return
        if (updateState.busy) return
        updateState.phase = UpdatePhase.DOWNLOADING
        updateState.downloadedBytes = 0
        updateState.totalBytes = asset.bytes
        updateState.status = "Mengunduh APK ${asset.version} dari GitHub fork…"
        scope.launch {
            try {
                val file = updateClient.downloadApk(asset) { downloaded, total ->
                    updateState.downloadedBytes = downloaded
                    updateState.totalBytes = total
                }
                updateState.downloadedPath = file.absolutePath
                updateState.phase = UpdatePhase.DOWNLOADED
                updateState.status = "Unduhan selesai dan SHA-256 cocok."
                tryInstallDownloaded()
            } catch (e: CancellationException) {
                throw e
            } catch (e: UpdateException) {
                updateState.phase = UpdatePhase.ERROR
                updateState.downloadedPath = null
                updateState.status = e.message
            }
        }
    }

    fun openInstallPermissionSettings() {
        try {
            context.startActivity(unknownAppsSettingsIntent(context))
        } catch (e: Exception) {
            updateState.phase = UpdatePhase.ERROR
            updateState.status = "Settings izin pasang aplikasi tidak bisa dibuka: ${e.message}"
        }
    }

    fun openUpdateReleasePage(page: String) {
        try {
            openReleasePage(context, page)
        } catch (e: UpdateException) {
            updateState.phase = UpdatePhase.ERROR
            updateState.status = e.message
        }
    }

    var session by remember { mutableStateOf(store.loadSession()) }
    var tab by remember { mutableStateOf(Tab.EMPLOYEES) }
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

    fun clearLocal() {
        store.clearSession()
        queue = emptyList()
        draftEmployee = null
        draftTitle = ""
        draftPrompt = ""
        session = null
        detailCode = null
    }

    fun handleError(e: ApiException) {
        if (e.sessionExpired) clearLocal()
        error = e.message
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
                        "${result.sent} tugas antrean terkirim."
                    result.sent > 0 ->
                        "${result.sent} tugas terkirim, ${result.remaining} masih antre. " +
                            (result.errorMessage ?: "")
                    result.remaining > 0 ->
                        "Antrean belum terkirim: ${result.errorMessage ?: "server belum terjangkau"}"
                    else -> "Antrean kosong."
                }
            } else if (result.sent > 0) {
                banner = "${result.sent} tugas antrean terkirim."
            }
        } catch (e: ApiException) {
            handleError(e)
        } finally {
            loading = false
        }
    }

    LaunchedEffect(session?.deviceId) {
        if (session != null) {
            retryQueue(showResult = false)
            refreshAll()
        }
    }

    CanvasBackground {
        if (session == null) {
            PairingScreen(
                api = api,
                updateState = updateState,
                onCheckUpdate = { checkUpdate() },
                onDownloadAndInstallUpdate = { downloadAndInstallUpdate() },
                onInstallDownloadedUpdate = { tryInstallDownloaded() },
                onOpenInstallPermission = { openInstallPermissionSettings() },
                onOpenReleasePage = { openUpdateReleasePage(it) },
                initialError = error,
                onPaired = { newSession ->
                    store.saveSession(newSession)
                    error = null
                    banner = "Pairing berhasil. Selamat datang, operator."
                    session = newSession
                    tab = Tab.EMPLOYEES
                }
            )
            return@CanvasBackground
        }

        Scaffold(
            containerColor = Color.Transparent,
            topBar = {
                // Sidebar Windows yang diciutkan menjadi header kaca melayang.
                Box(Modifier.fillMaxWidth().padding(start = 12.dp, end = 12.dp, top = 12.dp)) {
                    GlassCard(contentPadding = PaddingValues(horizontal = 16.dp, vertical = 10.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Box(
                                Modifier.size(30.dp).clip(RoundedCornerShape(9.dp))
                                    .background(Brush.linearGradient(listOf(Color(0xFFDCE9F7), Color(0xFFF7E8C8)))),
                                contentAlignment = Alignment.Center
                            ) { Text("M", fontWeight = FontWeight.Bold, color = Win.Ink) }
                            Spacer(Modifier.width(10.dp))
                            Column(Modifier.weight(1f)) {
                                Text("Muse4AI", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = Win.Ink)
                                Text(
                                    server?.name ?: "Operator Android",
                                    fontSize = 12.sp, color = Win.Ink2, maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                            if (loading) {
                                CircularProgressIndicator(Modifier.size(18.dp), color = Win.Accent, strokeWidth = 2.dp)
                                Spacer(Modifier.width(8.dp))
                            }
                            TextButton(onClick = {
                                scope.launch { retryQueue(showResult = false); refreshAll() }
                            }) { Text("↻ Muat ulang", color = Win.Ink, fontSize = 13.sp) }
                            TextButton(onClick = {
                                clearLocal()
                                banner = null
                                error = "Sudah keluar. Token lokal dihapus; pairing ulang untuk masuk."
                            }) { Text("Keluar", color = Win.Ink2, fontSize = 13.sp) }
                        }
                    }
                }
            },
            bottomBar = {
                if (detailCode == null) {
                    Box(Modifier.fillMaxWidth().padding(start = 12.dp, end = 12.dp, bottom = 12.dp)) {
                        GlassCard(contentPadding = PaddingValues(6.dp)) {
                            Row(Modifier.fillMaxWidth()) {
                                Tab.values().forEach { item ->
                                    val on = tab == item
                                    val badge = when (item) {
                                        Tab.QUEUE -> tasks.count {
                                            taskMatchesFilter(it.status, TaskFilter.OPEN) ||
                                                taskMatchesFilter(it.status, TaskFilter.WAITING)
                                        } + queue.size
                                        else -> 0
                                    }
                                    Column(
                                        Modifier.weight(1f).clip(RoundedCornerShape(14.dp))
                                            .background(if (on) Win.Surface else Color.Transparent)
                                            .semantics { role = Role.Tab; selected = on }
                                            .clickable { tab = item }
                                            .padding(vertical = 8.dp),
                                        horizontalAlignment = Alignment.CenterHorizontally
                                    ) {
                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                            Text(item.icon, fontSize = 19.sp,
                                                color = if (on) Win.Ink else Win.Ink2)
                                            if (badge > 0) {
                                                Spacer(Modifier.width(6.dp))
                                                Box(
                                                    Modifier.clip(CircleShape)
                                                        .background(Win.Ink.copy(alpha = 0.08f))
                                                        .padding(horizontal = 7.dp, vertical = 1.dp)
                                                ) {
                                                    Text("$badge", fontSize = 12.sp,
                                                        fontWeight = FontWeight.SemiBold, color = Win.Ink)
                                                }
                                            }
                                        }
                                        Text(item.label, fontSize = 13.sp,
                                            fontWeight = if (on) FontWeight.SemiBold else FontWeight.Normal,
                                            color = if (on) Win.Ink else Win.Ink2)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        ) { padding ->
            Column(Modifier.fillMaxSize().padding(padding)) {
                if (loading) {
                    LinearProgressIndicator(
                        Modifier.fillMaxWidth().padding(horizontal = 16.dp),
                        color = Win.Accent, trackColor = Win.AccentSoft
                    )
                }
                banner?.let { InfoBand(it, isError = false) { banner = null } }
                error?.let { InfoBand(it, isError = true) { error = null } }

                val openDetail = detailCode
                if (openDetail != null) {
                    TaskDetailScreen(
                        code = openDetail, api = api,
                        onBack = { detailCode = null; scope.launch { refreshAll() } },
                        onError = { e -> handleError(e) },
                        onBanner = { banner = it }
                    )
                } else when (tab) {
                    Tab.EMPLOYEES -> EmployeesTab(
                        server = server, employees = employees, accounts = accounts,
                        tasks = tasks, queue = queue, baseUrl = session?.baseUrl ?: "",
                        loading = loading,
                        onEmployeeClick = { employee ->
                            draftEmployee = employee.ref
                            store.saveDraft(draftEmployee, draftTitle, draftPrompt)
                            tab = Tab.STUDIO
                        },
                        onRetryQueue = { scope.launch { retryQueue(showResult = true); refreshAll() } },
                        onRefresh = { scope.launch { refreshAll() } },
                        updateState = updateState,
                        onCheckUpdate = { checkUpdate() },
                        onDownloadAndInstallUpdate = { downloadAndInstallUpdate() },
                        onInstallDownloadedUpdate = { tryInstallDownloaded() },
                        onOpenInstallPermission = { openInstallPermissionSettings() },
                        onOpenReleasePage = { openUpdateReleasePage(it) }
                    )
                    Tab.QUEUE -> QueueTab(
                        tasks = tasks, queueCount = queue.size, loading = loading,
                        onTaskClick = { detailCode = it },
                        onRefresh = { scope.launch { refreshAll() } }
                    )
                    Tab.STUDIO -> StudioTab(
                        employees = employees, selectedEmployee = draftEmployee,
                        title = draftTitle, prompt = draftPrompt,
                        queueCount = queue.size, sending = loading,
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
                                error = "Pilih karyawan dulu."
                            } else if (prompt.isEmpty()) {
                                error = "Prompt masih kosong."
                            } else {
                                val title = draftTitle.trim().ifBlank { null }
                                val requestId = QueueLogic.ensureRequestId(null, "android")
                                val currentSession = session
                                scope.launch {
                                    loading = true
                                    val pendingItem = QueuedTask(
                                        requestId = requestId, employee = employee,
                                        prompt = prompt, title = title,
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
                                        draftPrompt = ""; draftTitle = ""
                                        store.clearDraft()
                                        banner = "Tugas terkirim: ${created.code} (${statusLabel(created.status)})."
                                        error = null
                                        tab = Tab.QUEUE
                                        refreshAll()
                                    } catch (e: ApiException) {
                                        if (e.isNetwork || e.httpStatus == 429 || (e.httpStatus ?: 0) in 500..599) {
                                            val updatedQueue = store.loadQueue().map { item ->
                                                if (item.requestId == requestId) item.copy(attempts = item.attempts + 1) else item
                                            }
                                            store.saveQueue(updatedQueue)
                                            queue = updatedQueue
                                            enqueueQueueRetry(context)
                                            draftPrompt = ""; draftTitle = ""
                                            store.clearDraft()
                                            banner = "Server tidak terjangkau. Tugas masuk antrean " +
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
}

@Composable
private fun PairingScreen(
    api: ApiClient,
    updateState: UpdateUiState,
    onCheckUpdate: () -> Unit,
    onDownloadAndInstallUpdate: () -> Unit,
    onInstallDownloadedUpdate: () -> Unit,
    onOpenInstallPermission: () -> Unit,
    onOpenReleasePage: (String) -> Unit,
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

    LazyColumn(
        Modifier.fillMaxSize().padding(horizontal = 20.dp),
        contentPadding = PaddingValues(top = 28.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    Modifier.size(30.dp).clip(RoundedCornerShape(9.dp))
                        .background(Brush.linearGradient(listOf(Color(0xFFDCE9F7), Color(0xFFF7E8C8)))),
                    contentAlignment = Alignment.Center
                ) { Text("M", fontWeight = FontWeight.Bold, color = Win.Ink) }
                Spacer(Modifier.width(10.dp))
                Text("Muse4AI", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = Win.Ink)
            }
        }
        item {
            SectionTitle(
                "Hubungkan perangkat",
                "Settings › API & agent › Server Login di PC membuat kode pairing. " +
                    "Login Muse tetap di PC; HP tidak menyimpan password/cookie Muse."
            )
        }
        item {
            GlassCard {
                Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    Text("Server Login", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = Win.Ink)
                    WinField(
                        label = "Alamat server", value = baseUrl,
                        onValueChange = { baseUrl = it },
                        placeholder = "http://100.x.y.z:47821", mono = true,
                        hint = "HTTP hanya boleh alamat Tailscale/LAN/loopback. HTTP publik ditolak.",
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri)
                    )
                    WinField(
                        label = "Kode pairing dari PC", value = userCode,
                        onValueChange = { userCode = it }, mono = true,
                        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters)
                    )
                    WinField(
                        label = "Nama perangkat", value = deviceName,
                        onValueChange = { deviceName = it }
                    )
                }
            }
        }
        error?.let { message -> item { InfoBand(message, isError = true) { error = null } } }
        status?.let { message ->
            item {
                Row(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp))
                        .background(Win.AccentSoft).padding(horizontal = 16.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    if (polling) CircularProgressIndicator(Modifier.size(16.dp), color = Win.Accent, strokeWidth = 2.dp)
                    Text(message, fontSize = 14.sp, color = Win.Ink)
                }
            }
        }
        item {
            if (polling) {
                SecondaryPill("Batalkan pairing") {
                    pollJob?.cancel()
                    polling = false
                    status = "Pairing dibatalkan."
                }
            } else {
                PrimaryPill("Mulai pairing", modifier = Modifier.fillMaxWidth()) {
                    if (userCode.isBlank()) {
                        error = "Kode pairing masih kosong. Ambil kode di Muse4AI PC."
                        return@PrimaryPill
                    }
                    error = null
                    polling = true
                    status = "Menghubungi server…"
                    pollJob = scope.launch {
                        try {
                            val (normalizedUrl, claim) = api.claim(baseUrl, userCode, deviceName)
                            status = "Menunggu persetujuan di PC. Buka Muse4AI di PC " +
                                "lalu setujui perangkat \"${deviceName.trim()}\"."
                            val deadline = System.currentTimeMillis() + claim.expiresInSec * 1000L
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
                }
            }
        }
        item {
            UpdateCard(
                state = updateState,
                onCheck = onCheckUpdate,
                onDownloadAndInstall = onDownloadAndInstallUpdate,
                onInstallDownloaded = onInstallDownloadedUpdate,
                onOpenInstallPermission = onOpenInstallPermission,
                onOpenReleasePage = onOpenReleasePage
            )
        }
    }
}

@Composable
private fun EmployeesTab(
    server: ServerStatus?,
    employees: List<Employee>,
    accounts: List<AccountStatus>,
    tasks: List<TaskItem>,
    queue: List<QueuedTask>,
    baseUrl: String,
    loading: Boolean,
    onEmployeeClick: (Employee) -> Unit,
    onRetryQueue: () -> Unit,
    onRefresh: () -> Unit,
    updateState: UpdateUiState,
    onCheckUpdate: () -> Unit,
    onDownloadAndInstallUpdate: () -> Unit,
    onInstallDownloadedUpdate: () -> Unit,
    onOpenInstallPermission: () -> Unit,
    onOpenReleasePage: (String) -> Unit
) {
    var segment by remember { mutableStateOf(0) } // 0 Tim, 1 Akun
    var search by remember { mutableStateOf("") }
    val working = employees.count { statusTone(it.status) == StatusTone.ACCENT }
    val shownEmployees = employees.filter {
        search.isBlank() ||
            "${it.name} ${it.ref} ${it.role ?: ""} ${it.description ?: ""}"
                .lowercase().contains(search.trim().lowercase())
    }
    LazyColumn(
        Modifier.fillMaxSize().padding(horizontal = 20.dp),
        contentPadding = PaddingValues(top = 20.dp, bottom = 20.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        item {
            SectionTitle(
                "Karyawan",
                "${employees.size} karyawan · $working sedang bekerja"
            )
        }
        item {
            GlassCard(contentPadding = PaddingValues(horizontal = 16.dp, vertical = 14.dp)) {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(server?.name ?: "Muse4AI PC", fontSize = 16.sp,
                                fontWeight = FontWeight.SemiBold, color = Win.Ink)
                            Text(baseUrl, fontSize = 12.sp, color = Win.Ink2,
                                fontFamily = FontFamily.Monospace, maxLines = 1,
                                overflow = TextOverflow.Ellipsis)
                        }
                        StatusPill(
                            if (server == null) "offline" else "ready",
                            if (server == null) "Belum termuat" else "Server terhubung"
                        )
                    }
                    val counts = listOfNotNull(
                        server?.version?.let { "Versi $it" },
                        server?.employeeCount?.let { "$it karyawan" },
                        server?.runningTasks?.let { "$it berjalan" },
                        server?.openTasks?.let { "$it terbuka" }
                    )
                    if (counts.isNotEmpty()) {
                        Text(counts.joinToString(" · "), fontSize = 13.sp, color = Win.Ink2)
                    }
                    if (server == null) {
                        Text("Status belum termuat. Tekan Muat ulang; bila PC mati, status offline itu jujur.",
                            fontSize = 13.sp, color = Win.Ink2)
                    }
                    server?.attention?.forEach {
                        Text("Perhatian: $it", fontSize = 13.sp, color = Win.AttentionInk)
                    }
                }
            }
        }
        item {
            UpdateCard(
                state = updateState,
                onCheck = onCheckUpdate,
                onDownloadAndInstall = onDownloadAndInstallUpdate,
                onInstallDownloaded = onInstallDownloadedUpdate,
                onOpenInstallPermission = onOpenInstallPermission,
                onOpenReleasePage = onOpenReleasePage
            )
        }
        if (queue.isNotEmpty()) {
            item {
                Column(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp))
                        .background(Win.AttentionSoft).padding(horizontal = 16.dp, vertical = 12.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text("Antrean offline: ${queue.size} tugas", fontSize = 14.sp,
                        fontWeight = FontWeight.SemiBold, color = Win.Ink)
                    queue.forEach { item ->
                        Text("• ${item.employee}: ${item.title ?: item.prompt.take(60)} (percobaan ${item.attempts})",
                            fontSize = 13.sp, color = Win.Ink)
                    }
                    SecondaryPill("Kirim ulang antrean", onClick = onRetryQueue)
                }
            }
        }
        item { Segmented(listOf("Tim", "Akun"), segment) { segment = it } }

        if (segment == 0) {
            item {
                WinField(
                    label = "Cari karyawan", value = search,
                    onValueChange = { search = it },
                    placeholder = "Nama, @handle, peran…"
                )
            }
            if (employees.isEmpty()) {
                item {
                    EmptyState(
                        "▦", "Belum ada karyawan",
                        "Karyawan belum termuat dari server. Pastikan Muse4AI di PC menyala, lalu muat ulang."
                    ) { SecondaryPill("Muat ulang", enabled = !loading, onClick = onRefresh) }
                }
            } else if (shownEmployees.isEmpty()) {
                item {
                    EmptyState("⌕", "Tidak ada karyawan yang cocok") {
                        SecondaryPill("Hapus filter") { search = "" }
                    }
                }
            }
            items(shownEmployees, key = { it.ref }) { employee ->
                val account = accounts.firstOrNull {
                    it.employee.equals(employee.ref, true) ||
                        it.employee.equals(employee.name, true) ||
                        it.alias.equals(employee.name, true)
                }
                val openTasks = tasks.count {
                    it.employee.equals(employee.ref, true) || it.employee.equals(employee.name, true)
                }
                GlassCard(onClick = { onEmployeeClick(employee) }) {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Avatar(employee.name, 48, employee.status)
                            Column(Modifier.weight(1f)) {
                                Text(employee.name, fontSize = 16.sp,
                                    fontWeight = FontWeight.SemiBold, color = Win.Ink,
                                    maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text("@${employee.ref.removePrefix("@")}", fontSize = 12.sp,
                                    color = Win.Ink2, fontFamily = FontFamily.Monospace,
                                    maxLines = 1, overflow = TextOverflow.Ellipsis)
                                employee.role?.let {
                                    Text(it, fontSize = 13.sp, color = Win.Ink2,
                                        maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                            }
                            StatusPill(employee.status)
                        }
                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Line("Akun", account?.alias ?: account?.employee ?: "Belum terbaca",
                                if (account == null) Win.AttentionInk else Win.Ink)
                            Line("Tugas", if (openTasks > 0) "$openTasks tugas terbaca" else "Tidak ada tugas terbaca")
                            employee.description?.let { Line("Tentang", it) }
                        }
                        Text("Ketuk untuk beri tugas →", fontSize = 13.sp,
                            fontWeight = FontWeight.Medium, color = Win.AccentInk)
                    }
                }
            }
        } else {
            if (accounts.isEmpty()) {
                item {
                    EmptyState(
                        "◉", "Status akun belum termuat",
                        "Status tersanitasi dari PC akan tampil di sini. Login dan cookie tetap hanya di PC."
                    ) { SecondaryPill("Muat ulang", enabled = !loading, onClick = onRefresh) }
                }
            }
            items(accounts, key = { it.employee }) { account ->
                GlassCard {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Avatar(account.alias ?: account.employee, 44, account.state)
                            Column(Modifier.weight(1f)) {
                                Text(account.alias ?: account.employee, fontSize = 16.sp,
                                    fontWeight = FontWeight.SemiBold, color = Win.Ink,
                                    maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(account.employee, fontSize = 13.sp, color = Win.Ink2,
                                    maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            StatusPill(account.state)
                        }
                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            account.proofLevel?.let { Line("Bukti", it) }
                            account.lastVerifiedAt?.let { Line("Terbukti", it) }
                            val proxy = listOfNotNull(account.proxyLabel, account.proxyHealth)
                                .joinToString(" · ")
                            if (proxy.isNotBlank()) Line("Proxy", proxy)
                            account.quotaLabel?.let { Line("Kuota", it) }
                            account.attention?.let { Line("Perhatian", it, Win.AttentionInk) }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun QueueTab(
    tasks: List<TaskItem>,
    queueCount: Int,
    loading: Boolean,
    onTaskClick: (String) -> Unit,
    onRefresh: () -> Unit
) {
    var filter by remember { mutableStateOf(TaskFilter.ALL) }
    var search by remember { mutableStateOf("") }
    val running = tasks.count { taskMatchesFilter(it.status, TaskFilter.OPEN) }
    val waiting = tasks.count { taskMatchesFilter(it.status, TaskFilter.WAITING) } + queueCount
    val shown = tasks.filter { taskMatchesFilter(it.status, filter) && taskMatchesSearch(it, search) }

    LazyColumn(
        Modifier.fillMaxSize().padding(horizontal = 20.dp),
        contentPadding = PaddingValues(top = 20.dp, bottom = 20.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        item {
            SectionTitle("Antrean", "${tasks.size} tugas · $running berjalan · $waiting antre")
        }
        item {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                items(TaskFilter.values().toList()) { f ->
                    val count = if (f == TaskFilter.ALL) tasks.size
                        else tasks.count { taskMatchesFilter(it.status, f) }
                    val on = filter == f
                    Row(
                        Modifier.clip(CircleShape)
                            .background(if (on) Win.Ink else Win.Glass)
                            .border(1.dp, if (on) Win.Ink else Color.White.copy(alpha = 0.85f), CircleShape)
                            .semantics { role = Role.Tab; selected = on }
                            .clickable { filter = f }
                            .padding(horizontal = 14.dp, vertical = 9.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(7.dp)
                    ) {
                        Text(f.label, fontSize = 14.sp, fontWeight = FontWeight.Medium,
                            color = if (on) Win.OnInk else Win.Ink)
                        Box(
                            Modifier.clip(CircleShape)
                                .background(if (on) Win.OnInk.copy(alpha = 0.2f) else Win.Ink.copy(alpha = 0.06f))
                                .padding(horizontal = 7.dp, vertical = 1.dp)
                        ) {
                            Text("$count", fontSize = 12.sp,
                                color = if (on) Win.OnInk else Win.Ink2)
                        }
                    }
                }
            }
        }
        item {
            WinField(
                label = "Cari tugas", value = search,
                onValueChange = { search = it },
                placeholder = "Kode, judul, karyawan, prompt…"
            )
        }
        if (shown.isEmpty()) {
            item {
                EmptyState(
                    "◷",
                    if (tasks.isEmpty()) "Belum ada tugas" else "Tidak ada tugas yang cocok",
                    if (tasks.isEmpty())
                        "Tugas dari HP dan PC akan tampil di sini. Beri tugas lewat tab Studio."
                    else "Coba filter atau kata cari lain."
                ) {
                    if (tasks.isEmpty()) {
                        SecondaryPill("Muat ulang", enabled = !loading, onClick = onRefresh)
                    } else {
                        SecondaryPill("Hapus filter") { filter = TaskFilter.ALL; search = "" }
                    }
                }
            }
        } else {
            item {
                GlassCard(contentPadding = PaddingValues(vertical = 6.dp)) {
                    Column {
                        shown.forEachIndexed { index, task ->
                            Row(
                                Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp))
                                    .clickable { onTaskClick(task.code) }
                                    .padding(horizontal = 12.dp, vertical = 12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(12.dp)
                            ) {
                                Text(task.code, Modifier.width(64.dp), fontSize = 13.sp,
                                    color = Win.Ink2, fontFamily = FontFamily.Monospace,
                                    maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Column(Modifier.weight(1f)) {
                                    Text(task.title ?: task.prompt ?: task.code, fontSize = 14.sp,
                                        fontWeight = FontWeight.Medium, color = Win.Ink,
                                        maxLines = 2, overflow = TextOverflow.Ellipsis)
                                    val sub = listOfNotNull(task.employee, task.updatedAt)
                                        .joinToString(" · ")
                                    if (sub.isNotBlank()) {
                                        Text(sub, fontSize = 12.sp, color = Win.Ink2,
                                            maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    }
                                }
                                StatusPill(task.status)
                            }
                            if (index < shown.lastIndex) {
                                Box(Modifier.fillMaxWidth().height(1.dp)
                                    .padding(horizontal = 12.dp).background(Win.Line))
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun StudioTab(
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
    val selectedEmp = employees.firstOrNull { it.ref == selectedEmployee }
    LazyColumn(
        Modifier.fillMaxSize().padding(horizontal = 20.dp),
        contentPadding = PaddingValues(top = 20.dp, bottom = 20.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        item {
            SectionTitle(
                "Studio",
                selectedEmp?.let { "Beri tugas ke ${it.name}" } ?: "Pilih karyawan, lalu tulis tugasnya"
            )
        }
        item {
            GlassCard {
                Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    Text("Karyawan", fontSize = 13.sp, fontWeight = FontWeight.Medium, color = Win.Ink)
                    if (employees.isEmpty()) {
                        Text("Karyawan belum termuat. Tekan Muat ulang di header.",
                            fontSize = 14.sp, color = Win.Ink2)
                    } else {
                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            employees.forEach { employee ->
                                val on = selectedEmployee == employee.ref
                                Row(
                                    Modifier.clip(CircleShape)
                                        .background(if (on) Win.Ink else Win.Surface)
                                        .border(1.dp, if (on) Win.Ink else Win.LineStrong, CircleShape)
                                        .semantics { role = Role.RadioButton; selected = on }
                                        .clickable { onEmployeeChange(employee.ref) }
                                        .padding(start = 6.dp, end = 14.dp, top = 6.dp, bottom = 6.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    Avatar(employee.name, 28, employee.status)
                                    Text(employee.name, fontSize = 14.sp,
                                        fontWeight = FontWeight.Medium,
                                        color = if (on) Win.OnInk else Win.Ink)
                                }
                            }
                        }
                    }
                    WinField(
                        label = "Judul (opsional)", value = title,
                        onValueChange = onTitleChange,
                        placeholder = "Judul singkat tugas"
                    )
                    WinField(
                        label = "Prompt / perintah", value = prompt,
                        onValueChange = onPromptChange, singleLine = false, minLines = 6,
                        placeholder = "Tulis tugas untuk karyawan…",
                        hint = "Draft tersimpan otomatis terenkripsi di HP."
                    )
                }
            }
        }
        if (queueCount > 0) {
            item {
                Row(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp))
                        .background(Win.AttentionSoft).padding(horizontal = 16.dp, vertical = 12.dp)
                ) {
                    Text("Ada $queueCount tugas di antrean offline.",
                        fontSize = 14.sp, color = Win.Ink)
                }
            }
        }
        item {
            PrimaryPill(
                if (sending) "Mengirim…" else "➤  Beri tugas",
                enabled = !sending, modifier = Modifier.fillMaxWidth(), onClick = onSend
            )
            Spacer(Modifier.height(8.dp))
            Text(
                "Bila server tidak terjangkau, tugas masuk antrean offline dengan " +
                    "request_id tetap lalu dikirim ulang otomatis.",
                fontSize = 13.sp, color = Win.Ink2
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
        Modifier.fillMaxSize().padding(horizontal = 20.dp),
        contentPadding = PaddingValues(top = 20.dp, bottom = 20.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                SecondaryPill("← Kembali", onClick = onBack)
                SecondaryPill("↻ Muat ulang", enabled = !loading) { scope.launch { load() } }
            }
        }
        if (loading) {
            item {
                LinearProgressIndicator(Modifier.fillMaxWidth(),
                    color = Win.Accent, trackColor = Win.AccentSoft)
            }
        }
        val current = task
        if (current == null) {
            item {
                EmptyState("◷", "Memuat detail tugas", "Mengambil tugas $code dari PC…")
            }
        } else {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text(current.code, fontSize = 13.sp, color = Win.Ink2,
                            fontFamily = FontFamily.Monospace)
                        StatusPill(current.status)
                    }
                    Text(current.title ?: current.code,
                        style = MaterialTheme.typography.headlineLarge, color = Win.Ink)
                    val sub = listOfNotNull(current.employee, current.updatedAt?.let { "Diperbarui $it" })
                        .joinToString(" · ")
                    if (sub.isNotBlank()) Text(sub, fontSize = 14.sp, color = Win.Ink2)
                    current.createdAt?.let {
                        Text("Dibuat $it", fontSize = 13.sp, color = Win.Ink2)
                    }
                }
            }
            current.prompt?.let { item { DetailSection("Prompt", it) } }
            current.result?.let { item { DetailSection("Hasil", it) } }
            if (current.turns.isNotEmpty()) {
                item {
                    Text("Percakapan", fontSize = 20.sp,
                        fontWeight = FontWeight.SemiBold, color = Win.Ink)
                }
                items(current.turns) { turn ->
                    val isUser = turn.role?.lowercase() in setOf("user", "operator", "human")
                    GlassCard {
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Avatar(if (isUser) "Operator" else (current.employee ?: "Karyawan"), 32)
                                Column {
                                    Text(
                                        when (turn.role?.lowercase()) {
                                            "user", "operator", "human" -> "Operator"
                                            "assistant", "employee", "muse" -> current.employee ?: "Karyawan"
                                            else -> turn.role ?: "Turn"
                                        },
                                        fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = Win.Ink
                                    )
                                    turn.at?.let { Text(it, fontSize = 12.sp, color = Win.Ink2) }
                                }
                            }
                            Text(turn.text, fontSize = 14.sp, lineHeight = 20.sp, color = Win.Ink)
                        }
                    }
                }
            }
            if (current.files.isNotEmpty()) {
                item {
                    GlassCard {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("File hasil", fontSize = 16.sp,
                                fontWeight = FontWeight.SemiBold, color = Win.Ink)
                            current.files.forEach { file ->
                                Text("▤  ${file.name}" + (file.sizeLabel?.let { " ($it)" } ?: ""),
                                    fontSize = 14.sp, color = Win.Ink)
                            }
                            Text("Unduh file belum termasuk kontrak MVP ini; file tetap di PC.",
                                fontSize = 13.sp, color = Win.Ink2)
                        }
                    }
                }
            }
            item {
                GlassCard {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        WinField(
                            label = "Follow-up ke tugas ini", value = followUp,
                            onValueChange = { followUp = it },
                            singleLine = false, minLines = 3,
                            placeholder = "Tulis follow-up…"
                        )
                        PrimaryPill("➤  Kirim follow-up", enabled = !loading,
                            modifier = Modifier.fillMaxWidth()) {
                            val message = followUp.trim()
                            if (message.isEmpty()) return@PrimaryPill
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
                        }
                    }
                }
            }
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    SecondaryPill("Batalkan tugas", enabled = !loading, danger = true) {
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
                    }
                    SecondaryPill("Jalankan ulang", enabled = !loading) {
                        scope.launch {
                            loading = true
                            try {
                                api.rerun(code)
                                onBanner("Tugas $code dijalankan ulang.")
                                load()
                            } catch (e: ApiException) {
                                onError(e)
                            } finally {
                                loading = false
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun DetailSection(title: String, body: String) {
    GlassCard {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(title, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = Win.Ink)
            Text(body, fontSize = 14.sp, lineHeight = 20.sp, color = Win.Ink)
        }
    }
}
