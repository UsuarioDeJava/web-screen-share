package com.webscreenshare.mobile

import android.Manifest
import android.annotation.SuppressLint
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewClientCompat
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * A tela é uma página (assets/web) num WebView: o WebRTC das transmissões e da voz roda
 * nela. Daqui saem só o que a página não faz sozinha: a conexão com o PC, o pareamento,
 * o leitor de QR, a permissão do microfone e a tela cheia.
 */
class MainActivity : AppCompatActivity() {

    private lateinit var prefs: Prefs
    private lateinit var web: WebView
    private lateinit var link: Link
    private val io = Executors.newSingleThreadExecutor()
    @Volatile private var pairing = 0
    private var pendingPermission: PermissionRequest? = null

    private val scanner = registerForActivityResult(ScanContract()) { result ->
        val text = result.contents ?: return@registerForActivityResult emit("pair", JSONObject().put("ok", false).toString())
        val qr = PcLink.parseQr(text)
        if (qr == null) emit("pair", JSONObject().put("ok", false).put("error", "QR não é do WSS Mobile").toString())
        else pairWith(qr.hosts, qr.code)
    }

    private val micPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        pendingPermission?.let { req -> if (ok) req.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) else req.deny() }
        pendingPermission = null
        emit("mic", JSONObject().put("granted", ok).toString())
    }

    private val cameraPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        emit("camera-permission", JSONObject().put("granted", ok).toString())
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this)
        volumeControlStream = AudioManager.STREAM_MUSIC
        web = WebView(this)
        web.setBackgroundColor(0xFF07080D.toInt())
        setContentView(web)

        val assets = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
        web.webViewClient = object : WebViewClientCompat() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                assets.shouldInterceptRequest(request.url)
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                request.url.host != "appassets.androidplatform.net"
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                runOnUiThread {
                    val wants = request.resources.toSet()
                    // Câmera: só com a permissão já dada (o PC liga sem perguntar nada aqui).
                    if (PermissionRequest.RESOURCE_VIDEO_CAPTURE in wants) {
                        val ok = granted(Manifest.permission.CAMERA) &&
                            (PermissionRequest.RESOURCE_AUDIO_CAPTURE !in wants || granted(Manifest.permission.RECORD_AUDIO))
                        if (ok) request.grant(wants.filter { it == PermissionRequest.RESOURCE_VIDEO_CAPTURE || it == PermissionRequest.RESOURCE_AUDIO_CAPTURE }.toTypedArray())
                        else request.deny()
                        return@runOnUiThread
                    }
                    if (PermissionRequest.RESOURCE_AUDIO_CAPTURE !in wants) { request.deny(); return@runOnUiThread }
                    if (granted(Manifest.permission.RECORD_AUDIO)) request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
                    else { pendingPermission = request; micPermission.launch(Manifest.permission.RECORD_AUDIO) }
                }
            }
        }
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = false
            setSupportZoom(false)
        }
        link = Link(prefs) { type, json -> emit(type, json) }
        web.addJavascriptInterface(Bridge(), "WssNative")
        web.loadUrl("https://appassets.androidplatform.net/assets/web/index.html")

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                web.evaluateJavascript("window.wssApp ? wssApp.back() : false") { handled ->
                    if (handled != "true") moveTaskToBack(true) // continua conectado em segundo plano
                }
            }
        })
    }

    // Saiu da tela (outro app, tela apagada): o Android corta a câmera; a página avisa o PC.
    override fun onStart() {
        super.onStart()
        emit("visibility", JSONObject().put("visible", true).toString())
    }

    override fun onStop() {
        emit("visibility", JSONObject().put("visible", false).toString())
        super.onStop()
    }

    override fun onDestroy() {
        watchMode(false)
        link.close()
        io.shutdownNow()
        web.destroy()
        super.onDestroy()
    }

    private fun granted(permission: String) =
        ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED

    /** Manda pra página: wssApp.native(nome, json). */
    private fun emit(name: String, json: String) {
        web.post {
            web.evaluateJavascript("window.wssApp && wssApp.native(${JSONObject.quote(name)}, ${JSONObject.quote(json)})", null)
        }
    }

    private fun pairWith(hosts: List<String>, code: String?) {
        val mine = ++pairing
        emit("pairing", JSONObject().put("asking", code == null).toString())
        io.execute {
            var error = "PC não encontrado na rede"
            for (host in hosts) {
                if (pairing != mine) return@execute
                try {
                    PcLink.info(host)
                    val result = PcLink.pair(host, code)
                    if (pairing != mine) return@execute
                    prefs.host = host
                    prefs.token = result.token
                    prefs.pcName = result.name
                    emit("pair", JSONObject().put("ok", true).put("name", result.name).toString())
                    link.connect()
                    return@execute
                } catch (e: PcError) {
                    error = e.message ?: error
                    if (e.status != 0 && e.status != 404) break
                } catch (_: Exception) {
                }
            }
            if (pairing == mine) emit("pair", JSONObject().put("ok", false).put("error", error).toString())
        }
    }

    private var fullscreen = false
    private var cameraOn = false

    // Tela cheia: deitado. Câmera ligada: segue o sensor mesmo com a rotação travada, pra a
    // imagem "tombar" junto com o celular. Fora disso, como o sistema mandar.
    private fun applyOrientation() {
        requestedOrientation = when {
            fullscreen -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            cameraOn -> ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR
            else -> ActivityInfo.SCREEN_ORIENTATION_FULL_USER
        }
    }

    // ---- som: a voz sai como mídia (fone bluetooth, sem "modo de chamada") ----
    private val audio by lazy { getSystemService(AUDIO_SERVICE) as AudioManager }
    @Volatile private var mediaWanted = false
    private val modeListener by lazy {
        AudioManager.OnModeChangedListener { mode -> if (mediaWanted && mode != AudioManager.MODE_NORMAL) runOnUiThread { forceMedia() } }
    }

    private var modeWatched = false
    private fun watchMode(on: Boolean) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || on == modeWatched) return
        runCatching { if (on) audio.addOnModeChangedListener(mainExecutor, modeListener) else audio.removeOnModeChangedListener(modeListener) }
        modeWatched = on
    }

    private fun forceMedia() {
        if (audio.mode != AudioManager.MODE_NORMAL) audio.mode = AudioManager.MODE_NORMAL
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) audio.clearCommunicationDevice()
        @Suppress("DEPRECATION")
        if (audio.isSpeakerphoneOn) audio.isSpeakerphoneOn = false
    }

    private fun hasHeadphones(): Boolean {
        val types = setOf(AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_WIRED_HEADSET,
            AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_USB_HEADSET, 26 /* TYPE_BLE_HEADSET */, 27 /* TYPE_BLE_SPEAKER */)
        return audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).any { it.type in types }
    }

    private fun setFullscreen(on: Boolean) {
        val controller = WindowCompat.getInsetsController(window, web)
        if (on) {
            controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            controller.hide(WindowInsetsCompat.Type.systemBars())
        } else {
            controller.show(WindowInsetsCompat.Type.systemBars())
        }
        fullscreen = on
        applyOrientation()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode = if (on) WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
                else WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT
            }
        }
    }

    /** O que a página pode chamar (window.WssNative). Roda numa thread do WebView. */
    inner class Bridge {
        @JavascriptInterface
        fun config(): String = JSONObject()
            .put("paired", prefs.token != null && prefs.host != null)
            .put("host", prefs.host ?: "")
            .put("pcName", prefs.pcName ?: "")
            .put("device", Build.MODEL ?: "Celular")
            .put("version", BuildConfig.VERSION_NAME)
            .put("ui", prefs.ui)
            .put("camera", granted(Manifest.permission.CAMERA))
            .put("cameraAsked", prefs.cameraAsked)
            .toString()

        @JavascriptInterface
        fun saveUi(json: String) { if (json.length < 20000) prefs.ui = json }

        /** Pede a permissão da câmera (uma vez: ao parear ou na primeira abertura). */
        @JavascriptInterface
        fun cameraPermission() = runOnUiThread {
            prefs.cameraAsked = true
            if (granted(Manifest.permission.CAMERA)) emit("camera-permission", JSONObject().put("granted", true).toString())
            else cameraPermission.launch(Manifest.permission.CAMERA)
        }

        @JavascriptInterface
        fun cameraAskedDone() { prefs.cameraAsked = true }

        @JavascriptInterface
        fun scan() = runOnUiThread {
            scanner.launch(ScanOptions().setDesiredBarcodeFormats(ScanOptions.QR_CODE).setPrompt("")
                .setBeepEnabled(false).setOrientationLocked(false))
        }

        @JavascriptInterface
        fun pair(input: String) {
            val host = PcLink.normalize(input)
            if (host == null) emit("pair", JSONObject().put("ok", false).put("error", "IP inválido").toString())
            else pairWith(listOf(host), null)
        }

        @JavascriptInterface
        fun cancelPair() { pairing++ }

        @JavascriptInterface
        fun connect() = link.connect()

        @JavascriptInterface
        fun disconnect() = link.disconnect()

        @JavascriptInterface
        fun send(json: String) = link.send(json)

        @JavascriptInterface
        fun forget() {
            link.disconnect()
            prefs.forget()
        }

        @JavascriptInterface
        fun fullscreen(on: Boolean) = runOnUiThread { setFullscreen(on) }

        @JavascriptInterface
        fun keepAwake(on: Boolean) = runOnUiThread {
            if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }

        @JavascriptInterface
        fun mic() = runOnUiThread {
            if (granted(Manifest.permission.RECORD_AUDIO)) emit("mic", JSONObject().put("granted", true).toString())
            else micPermission.launch(Manifest.permission.RECORD_AUDIO)
        }

        /** Fone (bluetooth, com fio, USB) ligado: aí o microfone dispensa o cancelamento de eco. */
        @JavascriptInterface
        fun headphones(): Boolean = hasHeadphones()

        /**
         * Voz no celular: o som fica como mídia, sem o "modo de chamada" que o microfone do
         * WebView liga (ele estraga o som de música e troca o bluetooth pro modo de ligação).
         */
        @JavascriptInterface
        fun mediaAudio(on: Boolean) = runOnUiThread {
            mediaWanted = on
            watchMode(on)
            forceMedia()
        }

        @JavascriptInterface
        fun cameraRotate(on: Boolean) = runOnUiThread {
            cameraOn = on
            applyOrientation()
        }
    }
}
