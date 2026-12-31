package com.oscarvelz.atlas

import android.app.Activity
import android.app.AlertDialog
import android.app.PendingIntent
import android.app.AlarmManager
import android.app.NotificationManager
import android.appwidget.AppWidgetManager
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.drawable.Icon
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.os.Message
import android.os.PowerManager
import android.os.SystemClock
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.provider.Settings
import android.text.Html
import android.util.Base64
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowManager
import android.webkit.*
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.lang.ref.WeakReference
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.URL

/**
 * Atlas para Android: un shell fino alrededor de la app web, cargada en vivo
 * desde GitHub Pages para que cada mejora web llegue sola. Los datos de la web
 * viven en el almacenamiento propio de este WebView, en este teléfono.
 *
 * La web habla con el shell por window.AtlasNative (detectado por presencia;
 * en el navegador ese objeto no existe):
 *  - version()
 *  - setChrome(hex): pinta las franjas de la cáscara (estado y navegación)
 *    con el color de fondo de la web, para que sigan a su tema.
 *  - caps(): qué sabe hacer esta carcasa. La web solo enseña lo que esté aquí,
 *    así que una carcasa vieja y una web nueva se entienden.
 *  - setReminders / takeActions: avisos con la app cerrada (Avisos.kt).
 *  - setWidgets / pinWidget / pin: pantalla de inicio (Widgets.kt).
 *  - fileStart, fileChunk, fileEnd: un archivo de la web, por trozos, para
 *    Descargas, para otra app o para el respaldo automático (Archivos.kt).
 *  - takeShared, readShared, dropShared: lo que otras apps comparten con Atlas.
 *  - setLock: pide la huella o el PIN del teléfono al abrir.
 *
 * Las descargas blob: de la web no pasan por el DownloadListener del WebView,
 * así que el shell inyecta un gancho que las entrega por este puente.
 */
class MainActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var root: FrameLayout
    private lateinit var frame: FrameLayout
    private lateinit var statusBg: View
    private val home = "https://oscarvelz.github.io/Atlas/"
    private val prefs by lazy { getSharedPreferences("atlas-shell", MODE_PRIVATE) }
    private var fileCb: ValueCallback<Array<Uri>>? = null
    @Volatile private var trusted = false
    @Volatile private var pageReady = false
    private var lastBack = 0L
    private var foto: Uri? = null
    private var velo: View? = null
    private var salida = 0L
    private var preguntando = false
    private val envio = ArrayList<Uri>()
    private val abiertos = HashMap<String, Envio>()
    private class Envio(val file: File, val name: String, val mime: String, val use: String)

    companion object {
        const val HASH = "atlas.hash"
        @Volatile var viva: WeakReference<MainActivity>? = null
        private const val CAPS = "avisos,widgets,atajos,compartir,recibir,bloqueo,copias,enlaces,camara,abrir"
        private const val TOPE = 100_000_000L
        private val DIRECCION = Regex("^#/(bundle/\\d+(/nota/\\d+)?|nueva/\\d+|avisos|ajustes|bandeja)?$")
        private const val AUT = BiometricManager.Authenticators.BIOMETRIC_WEAK or BiometricManager.Authenticators.DEVICE_CREDENTIAL
        private const val RQ_PERMISO = 8
        private const val RQ_FILES = 7
        private const val REPO_RELEASES = "https://api.github.com/repos/Oscarvelz/Atlas/releases?per_page=30"
        private const val DL_HOOK = """
(function(){
  if (window.__atlasDlHook) return; window.__atlasDlHook = true;
  document.addEventListener('click', function(e){
    var a = e.target && e.target.closest ? e.target.closest('a[download]') : null;
    if (!a) return;
    var href = a.getAttribute('href') || '';
    if (href.indexOf('blob:') !== 0) return;
    e.preventDefault(); e.stopPropagation();
    var name = a.getAttribute('download') || 'atlas';
    fetch(href).then(function(r){ return r.blob(); }).then(function(b){
      var N = window.AtlasNative, id = N.fileStart(name, b.type || 'application/octet-stream', 'descarga'), at = 0, STEP = 786432;
      function next(){
        if (at >= b.size) { N.fileEnd(id); return; }
        var fr = new FileReader();
        fr.onload = function(){ var s = String(fr.result || ''); if (N.fileChunk(id, s.substring(s.indexOf(',') + 1))) { at += STEP; next(); } };
        fr.readAsDataURL(b.slice(at, at + STEP));
      }
      if (id) next();
    }).catch(function(){});
  }, true);
})();
"""
    }

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        viva = WeakReference(this)
        window.setDecorFitsSystemWindows(false)
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT
        window.isNavigationBarContrastEnforced = false
        window.isStatusBarContrastEnforced = false

        root = FrameLayout(this)
        frame = FrameLayout(this)
        web = WebView(this)
        // Solo «Atlas de prueba» se deja inspeccionar.
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DE_PRUEBA)
        statusBg = View(this)
        frame.addView(web, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        root.addView(frame, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        root.addView(statusBg, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, Gravity.TOP))
        root.setOnApplyWindowInsetsListener { _, insets ->
            val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
            val ime = insets.getInsets(WindowInsets.Type.ime())
            frame.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, ime.bottom))
            statusBg.layoutParams = (statusBg.layoutParams as FrameLayout.LayoutParams).apply { height = bars.top }
            WindowInsets.CONSUMED
        }
        setContentView(root)
        // Color de arranque de las franjas: sigue al modo noche del sistema
        // hasta que la web imponga el suyo por el puente (setChrome), porque
        // el tema de Atlas puede ser claro, oscuro u OLED sin importar el
        // sistema. Sin esto, la franja de navegación quedaba crema (#FAF6EF)
        // bajo la app en oscuro: la barra blanca que Oscar cazó.
        val night = (resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK) ==
            android.content.res.Configuration.UI_MODE_NIGHT_YES
        val chrome0 = Color.parseColor(if (night) "#1D1A16" else "#FAF6EF")
        statusBg.setBackgroundColor(chrome0)
        root.setBackgroundColor(chrome0)

        web.settings.apply {
            javaScriptEnabled = true; domStorageEnabled = true; databaseEnabled = true
            // Sin caché HTTP: Pages sirve max-age de 10 minutos y el WebView repetía la
            // versión vieja tras cada publicación web. El service worker de la propia
            // web guarda su copia para abrir sin conexión.
            cacheMode = WebSettings.LOAD_NO_CACHE
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false; allowContentAccess = true
            setSupportMultipleWindows(true); javaScriptCanOpenWindowsAutomatically = true
            userAgentString = "$userAgentString AtlasAndroid/${BuildConfig.VERSION_NAME}"
        }
        ServiceWorkerController.getInstance().serviceWorkerWebSettings.apply {
            cacheMode = WebSettings.LOAD_NO_CACHE; allowContentAccess = true; allowFileAccess = false
        }
        if (BuildConfig.DE_PRUEBA) ServiceWorkerController.getInstance().setServiceWorkerClient(object : ServiceWorkerClient() {
            override fun shouldInterceptRequest(r: WebResourceRequest): WebResourceResponse? = deDentro(r)
        })
        CookieManager.getInstance().setAcceptCookie(true)
        web.addJavascriptInterface(Bridge(), "AtlasNative")
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                if (isApp(r.url)) return false
                openOutside(r.url); return true
            }
            override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? = if (BuildConfig.DE_PRUEBA) deDentro(r) else null
            override fun onPageStarted(v: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                trusted = url != null && isApp(Uri.parse(url)); pageReady = false
            }
            override fun onPageFinished(v: WebView, url: String?) {
                trusted = url != null && isApp(Uri.parse(url)); pageReady = trusted
                if (trusted) v.evaluateJavascript(DL_HOOK, null)
            }
            override fun onReceivedError(v: WebView, r: WebResourceRequest, e: WebResourceError) {
                if (!r.isForMainFrame) return
                v.loadDataWithBaseURL(home, "<html><head><meta name=viewport content='width=device-width'><style>" +
                    "@media (prefers-color-scheme: dark){body{background:#1D1A16 !important;color:#F0E9DC !important}}" +
                    "</style></head>" +
                    "<body style=\"background:#FAF6EF;color:#2A241D;font:18px sans-serif;padding:32px;line-height:1.5\">" +
                    "<p>Atlas necesita internet la primera vez que abre; después funciona sin conexión.</p>" +
                    "<p><a style=\"color:#B6491F\" href=\"$home\">Intentar de nuevo</a></p></body></html>", "text/html", "utf-8", null)
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(v: WebView, cb: ValueCallback<Array<Uri>>, p: FileChooserParams): Boolean {
                fileCb?.onReceiveValue(null); fileCb = cb; foto = null
                if (p.isCaptureEnabled) try {
                    // La cámara escribe en un archivo prestado, sin pedir permiso de cámara.
                    val u = Archivos.uri(this@MainActivity, Archivos.nuevo(this@MainActivity, "camara", "foto-${System.currentTimeMillis()}.jpg"))
                    val i = Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, u).addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    i.clipData = ClipData.newRawUri("", u)
                    startActivityForResult(i, RQ_FILES); foto = u
                    return true
                } catch (_: Exception) { foto = null }
                return try { startActivityForResult(p.createIntent().putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true), RQ_FILES); true }
                catch (e: Exception) { fileCb = null; false }
            }
            override fun onCreateWindow(v: WebView, dialog: Boolean, gesture: Boolean, msg: Message): Boolean {
                val probe = WebView(this@MainActivity)
                var done = false
                fun take(pv: WebView, u: Uri?): Boolean {
                    if (u == null || u.scheme == "about" || done) return true
                    done = true
                    if (isApp(u)) web.loadUrl(u.toString()) else openOutside(u)
                    pv.post { pv.stopLoading(); pv.destroy() }
                    return true
                }
                probe.webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(pv: WebView, r: WebResourceRequest): Boolean = take(pv, r.url)
                    override fun onPageStarted(pv: WebView, url: String?, favicon: android.graphics.Bitmap?) { take(pv, url?.let { Uri.parse(it) }) }
                }
                (msg.obj as WebView.WebViewTransport).webView = probe
                msg.sendToTarget()
                return true
            }
        }
        web.setDownloadListener { url, _, _, _, _ ->
            if (url.startsWith("http")) openOutside(Uri.parse(url))
        }
        if (state != null) web.restoreState(state) else web.loadUrl(home + (destino(intent) ?: ""))
        if (state == null) recibir(intent)
        if (prefs.getBoolean("bloqueo", false)) { window.addFlags(WindowManager.LayoutParams.FLAG_SECURE); taparYPedir() }
        Thread { Archivos.barrer(this); Avisos.atender(this); Avisos.fijar(this); Avisos.programar(this) }.start()
        checkUpdate()
    }

    /** Atlas de prueba lleva su web dentro: así se prueba una rama sin publicarla. */
    private fun deDentro(r: WebResourceRequest): WebResourceResponse? {
        if (r.method != "GET" || r.url.host != "oscarvelz.github.io" || !isApp(r.url)) return null
        val f = (r.url.path ?: "").removePrefix("/Atlas").trim('/').ifEmpty { "index.html" }
        val tipo = when (f.substringAfterLast('.')) {
            "html" -> "text/html"; "js" -> "text/javascript"; "css" -> "text/css"; "png" -> "image/png"; "svg" -> "image/svg+xml"
            "woff2" -> "font/woff2"; "webmanifest" -> "application/manifest+json"; else -> "application/octet-stream"
        }
        return try { WebResourceResponse(tipo, if (tipo.startsWith("text")) "utf-8" else null, assets.open("web/$f")) }
        catch (_: Exception) { WebResourceResponse("text/plain", "utf-8", 404, "No esta", emptyMap(), "".byteInputStream()) }
    }

    /** Solo direcciones de la propia app: cualquiera puede mandar un Intent. */
    private fun destino(i: Intent?): String? = i?.getStringExtra(HASH)?.takeIf { DIRECCION.matches(it) }

    private fun js(code: String) = runOnUiThread { if (pageReady) web.evaluateJavascript(code, null) }
    fun avisarWeb() = js("window.AtlasInbox&&window.AtlasInbox()")

    private fun isApp(u: Uri): Boolean {
        val s = u.scheme ?: return false
        if (s == "blob" || s == "data" || s == "about") return true
        return s == "https" && u.host == "oscarvelz.github.io" && ((u.path ?: "") == "/Atlas" || (u.path ?: "").startsWith("/Atlas/"))
    }

    private fun openOutside(u: Uri) {
        try {
            val i = if (u.scheme == "intent") Intent.parseUri(u.toString(), Intent.URI_INTENT_SCHEME).apply { selector = null; component = null }
                    else Intent(Intent.ACTION_VIEW, u)
            startActivity(i.addCategory(Intent.CATEGORY_BROWSABLE))
        } catch (_: Exception) {
            Toast.makeText(this, "Ninguna app puede abrir este enlace.", Toast.LENGTH_SHORT).show()
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(rq: Int, rc: Int, d: Intent?) {
        when (rq) {
            RQ_FILES -> {
                val cd = d?.clipData
                val tomada = foto; foto = null
                val res: Array<Uri>? = if (rc != RESULT_OK) null
                    else if (tomada != null) arrayOf(tomada)
                    else if (cd != null) Array(cd.itemCount) { cd.getItemAt(it).uri }
                    else WebChromeClient.FileChooserParams.parseResult(rc, d)
                fileCb?.onReceiveValue(res); fileCb = null
            }
            else -> super.onActivityResult(rq, rc, d)
        }
    }

    /* ---------- el puente ---------- */

    inner class Bridge {
        @JavascriptInterface fun version(): String = BuildConfig.VERSION_NAME

        /** La web manda el color de su fondo (--bg) y las franjas de la
         *  cáscara (estado y navegación) se pintan de ese color. */
        @JavascriptInterface fun setChrome(hex: String) {
            if (!trusted) return
            if (!Regex("^#[0-9a-fA-F]{6}$").matches(hex.trim())) return
            val c = Color.parseColor(hex.trim())
            runOnUiThread {
                root.setBackgroundColor(c)
                statusBg.setBackgroundColor(c)
            }
        }

        /** La usan las webs anteriores a la 1.6.0; las nuevas mandan por trozos. */
        @JavascriptInterface fun saveFile(name: String, base64: String, mime: String) {
            if (!trusted) return
            try {
                val f = Archivos.nuevo(this@MainActivity, "saliente", name).apply { writeBytes(Base64.decode(base64, Base64.DEFAULT)) }
                descargar(f, name, mime)
            } catch (e: Exception) { decir("No se pudo guardar el archivo: ${e.message}") }
        }

        @JavascriptInterface fun caps(): String = if (trusted) CAPS else ""

        @JavascriptInterface fun status(): String {
            if (!trusted) return ""
            val am = getSystemService(AlarmManager::class.java)
            return JSONObject()
                .put("notifications", getSystemService(NotificationManager::class.java).areNotificationsEnabled())
                .put("exact", Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms())
                .put("battery", getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(packageName))
                .put("lock", prefs.getBoolean("bloqueo", false))
                .put("canLock", getSystemService(BiometricManager::class.java).canAuthenticate(AUT) == BiometricManager.BIOMETRIC_SUCCESS)
                .put("widgets", Widgets.puestos(this@MainActivity))
                .put("lastBackup", prefs.getLong("respaldo", 0L))
                .put("backups", try { Archivos.respaldos(this@MainActivity).size } catch (_: Exception) { 0 }).toString()
        }

        @JavascriptInterface fun setReminders(json: String) { if (trusted) try { Avisos.guardar(this@MainActivity, json) } catch (_: Exception) {} }
        @JavascriptInterface fun takeActions(): String = if (trusted) Avisos.recoger(this@MainActivity) else "[]"
        @JavascriptInterface fun setWidgets(json: String) { if (trusted) try { Widgets.guardar(this@MainActivity, json) } catch (_: Exception) {} }

        @JavascriptInterface fun ask(what: String) { if (trusted) runOnUiThread { pedir(what) } }

        /** Poner o quitar el bloqueo pide la huella: quien toma prestado el teléfono no lo cambia. */
        @JavascriptInterface fun setLock(on: Boolean) {
            if (!trusted || on == prefs.getBoolean("bloqueo", false)) return
            runOnUiThread {
                autenticar(if (on) "Poner el bloqueo de Atlas" else "Quitar el bloqueo de Atlas") { ok ->
                    if (!ok) return@autenticar
                    prefs.edit().putBoolean("bloqueo", on).commit()
                    if (on) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE) else window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
                }
            }
        }

        @JavascriptInterface fun pin(json: String): Boolean {
            if (!trusted) return false
            val sm = getSystemService(ShortcutManager::class.java)
            if (!sm.isRequestPinShortcutSupported) return false
            return try {
                val o = JSONObject(json)
                val hash = o.getString("hash").takeIf { DIRECCION.matches(it) } ?: return false
                val png = Base64.decode(o.optString("icon"), Base64.DEFAULT)
                val icon = BitmapFactory.decodeByteArray(png, 0, png.size)?.let { Icon.createWithAdaptiveBitmap(it) } ?: Icon.createWithResource(this@MainActivity, R.mipmap.ic_launcher)
                sm.requestPinShortcut(ShortcutInfo.Builder(this@MainActivity, o.getString("id")).setShortLabel(o.getString("label").take(40).ifBlank { "Atlas" }).setIcon(icon)
                    .setIntent(Intent(this@MainActivity, MainActivity::class.java).setAction("atlas.ATAJO").putExtra(HASH, hash)).build(), null)
            } catch (_: Exception) { false }
        }

        @JavascriptInterface fun pinWidget(): Boolean {
            if (!trusted) return false
            val m = AppWidgetManager.getInstance(this@MainActivity)
            if (!m.isRequestPinAppWidgetSupported) return false
            runOnUiThread {
                AlertDialog.Builder(this@MainActivity).setTitle("¿Qué widget?").setItems(arrayOf("Mis bundles", "Las notas de un bundle")) { _, i ->
                    m.requestPinAppWidget(ComponentName(this@MainActivity, if (i == 0) WidgetBundles::class.java else WidgetNotas::class.java), null, null)
                }.setNegativeButton("Cancelar", null).show()
            }
            return true
        }

        /* Archivos que salen, por trozos. */

        @JavascriptInterface fun fileStart(name: String, mime: String, use: String): String {
            if (!trusted || use !in listOf("descarga", "copia", "compartir", "abrir")) return ""
            val id = java.util.UUID.randomUUID().toString()
            synchronized(abiertos) { abiertos[id] = Envio(Archivos.nuevo(this@MainActivity, "saliente", name).apply { createNewFile() }, name, mime, use) }
            return id
        }
        @JavascriptInterface fun fileChunk(id: String, base64: String): Boolean {
            val e = synchronized(abiertos) { abiertos[id] } ?: return false
            return try { FileOutputStream(e.file, true).use { it.write(Base64.decode(base64, Base64.DEFAULT)) }; true } catch (x: Exception) {
                synchronized(abiertos) { abiertos.remove(id) }; e.file.delete()
                decir("No se pudo guardar el archivo: ${x.message}"); false
            }
        }
        @JavascriptInterface fun fileEnd(id: String): Boolean {
            val e = synchronized(abiertos) { abiertos.remove(id) } ?: return false
            val yo = this@MainActivity
            return try {
                when (e.use) {
                    "descarga" -> descargar(e.file, e.name, e.mime)
                    "copia" -> {
                        Archivos.aDescargas(yo, e.file, e.name, e.mime, "/Atlas"); e.file.delete()
                        Archivos.conservar(yo, 7)
                        prefs.edit().putLong("respaldo", System.currentTimeMillis()).apply()
                    }
                    "compartir" -> synchronized(envio) { envio.add(Archivos.uri(yo, e.file)) }
                    else -> {
                        val u = Archivos.uri(yo, e.file)
                        startActivity(Intent.createChooser(Intent(Intent.ACTION_VIEW).setDataAndType(u, e.mime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), null))
                    }
                }
                true
            } catch (_: ActivityNotFoundException) { false } catch (x: Exception) { if (e.use != "abrir") decir("No se pudo guardar el archivo: ${x.message}"); false }
        }

        @JavascriptInterface fun share(title: String, text: String) {
            if (!trusted) return
            val uris = synchronized(envio) { ArrayList(envio).also { envio.clear() } }
            val i = Intent(if (uris.size > 1) Intent.ACTION_SEND_MULTIPLE else Intent.ACTION_SEND)
            if (text.isNotBlank()) i.putExtra(Intent.EXTRA_TEXT, text)
            if (title.isNotBlank()) i.putExtra(Intent.EXTRA_SUBJECT, title)
            if (uris.isEmpty()) i.type = "text/plain" else {
                val tipos = uris.map { contentResolver.getType(it) ?: "*/*" }.toSet()
                i.type = tipos.singleOrNull() ?: if (tipos.all { it.startsWith("image/") }) "image/*" else "*/*"
                if (uris.size > 1) i.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris) else i.putExtra(Intent.EXTRA_STREAM, uris[0])
                i.clipData = ClipData.newRawUri("", uris[0]).apply { uris.drop(1).forEach { addItem(ClipData.Item(it)) } }
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            runOnUiThread { startActivity(Intent.createChooser(i, null)) }
        }

        /* Lo que otras apps mandaron a Atlas. */

        @JavascriptInterface fun takeShared(): String = if (trusted) prefs.getString("recibido", "[]")!! else "[]"
        @JavascriptInterface fun readShared(id: String, at: Int, size: Int): String {
            if (!trusted || !Regex("^[0-9a-f-]{36}$").matches(id)) return ""
            val f = File(File(cacheDir, "recibido"), id)
            return RandomAccessFile(f, "r").use { r ->
                r.seek(at.toLong())
                val b = ByteArray(minOf(size.toLong(), 4_000_000L, r.length() - at).toInt().coerceAtLeast(0))
                r.readFully(b)
                Base64.encodeToString(b, Base64.NO_WRAP)
            }
        }
        @JavascriptInterface fun dropShared() {
            if (!trusted) return
            prefs.edit().remove("recibido").commit()
            File(cacheDir, "recibido").deleteRecursively()
        }

        @JavascriptInterface fun linkInfo(id: String, url: String) {
            if (!trusted) return
            Thread {
                val r = try { leerEnlace(url) } catch (_: Exception) { null }
                js("window.AtlasLink&&window.AtlasLink(${JSONObject.quote(id)},${r?.toString()?.replace("\u2028", " ")?.replace("\u2029", " ") ?: "null"})")
            }.start()
        }

        @JavascriptInterface fun atRoot(msg: String) {
            runOnUiThread { leaveOnSecondBack(msg.ifBlank { "Toca atrás otra vez para cerrar Atlas" }) }
        }
    }

    private fun decir(t: String) = runOnUiThread { Toast.makeText(this, t, Toast.LENGTH_LONG).show() }
    private fun descargar(f: File, name: String, mime: String) {
        Archivos.aDescargas(this, f, name, mime, ""); f.delete()
        decir("Guardado en Descargas: ${Archivos.limpio(name)}")
    }

    /* ---------- permisos ---------- */

    private fun pedir(what: String) {
        try {
            when (what) {
                "avisos" -> {
                    val p = "android.permission.POST_NOTIFICATIONS"
                    val pedido = prefs.getBoolean("pidioAvisos", false)
                    if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED && (!pedido || shouldShowRequestPermissionRationale(p))) {
                        prefs.edit().putBoolean("pidioAvisos", true).apply()
                        requestPermissions(arrayOf(p), RQ_PERMISO)
                    } else if (!getSystemService(NotificationManager::class.java).areNotificationsEnabled())
                        startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName))
                }
                "exacta" -> if (Build.VERSION.SDK_INT >= 31) startActivity(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:$packageName")))
                "bateria" -> startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
            }
        } catch (_: Exception) { decir("Ábrelo en los ajustes de tu teléfono, en la ficha de Atlas.") }
    }

    override fun onRequestPermissionsResult(rq: Int, p: Array<out String>, r: IntArray) {
        super.onRequestPermissionsResult(rq, p, r)
        if (rq == RQ_PERMISO) Thread { Avisos.fijar(this); Avisos.programar(this) }.start()
    }

    /* ---------- bloqueo ---------- */

    private fun autenticar(titulo: String, listo: (Boolean) -> Unit) {
        if (preguntando) return
        preguntando = true
        try {
            BiometricPrompt.Builder(this).setTitle(titulo).setAllowedAuthenticators(AUT).build().authenticate(CancellationSignal(), mainExecutor, object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(r: BiometricPrompt.AuthenticationResult?) { preguntando = false; listo(true) }
                override fun onAuthenticationError(code: Int, m: CharSequence?) { preguntando = false; listo(false) }
            })
        } catch (_: Exception) { preguntando = false; listo(false) }
    }

    private fun taparYPedir() {
        // Si la persona quitó el bloqueo del teléfono, no hay con qué abrir: se entra sin él.
        if (getSystemService(BiometricManager::class.java).canAuthenticate(AUT) == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED) {
            prefs.edit().putBoolean("bloqueo", false).commit(); destapar(); return
        }
        if (velo == null) {
            val texto = getColor(R.color.w_texto)
            velo = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; setBackgroundColor(getColor(R.color.atlas_bg)); isClickable = true
                addView(TextView(this@MainActivity).apply { text = "Atlas está bloqueada"; textSize = 20f; setTextColor(texto); gravity = Gravity.CENTER; setTypeface(typeface, android.graphics.Typeface.BOLD) })
                addView(Button(this@MainActivity).apply { text = "Desbloquear"; isAllCaps = false; setOnClickListener { pedirEntrada() } },
                    LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = (20 * resources.displayMetrics.density).toInt() })
            }
            root.addView(velo, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            web.visibility = View.INVISIBLE
        }
        root.post { pedirEntrada() }
    }
    private fun pedirEntrada() = autenticar("Abrir Atlas") { if (it) destapar() }
    private fun destapar() { velo?.let { root.removeView(it) }; velo = null; web.visibility = View.VISIBLE }

    override fun onStop() { super.onStop(); salida = SystemClock.elapsedRealtime() }
    override fun onStart() {
        super.onStart()
        // Un minuto fuera vuelve a pedirlo; tomar una foto o elegir un archivo no.
        if (salida > 0 && velo == null && fileCb == null && prefs.getBoolean("bloqueo", false) && SystemClock.elapsedRealtime() - salida > 60_000) taparYPedir()
    }
    override fun onResume() { super.onResume(); viva = WeakReference(this); avisarWeb() }

    /* ---------- recibir de otras apps ---------- */

    private fun recibir(i: Intent?) {
        if (i == null || (i.action != Intent.ACTION_SEND && i.action != Intent.ACTION_SEND_MULTIPLE) || i.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
        @Suppress("DEPRECATION")
        val uris = (if (i.action == Intent.ACTION_SEND) listOfNotNull(i.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)) else i.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM) ?: emptyList())
            // Solo contenido prestado por otra app; nunca un archivo propio de Atlas.
            .filter { it.scheme == "content" && it.authority?.startsWith(packageName) != true }
        val texto = i.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString() ?: ""
        val asunto = i.getStringExtra(Intent.EXTRA_SUBJECT) ?: ""
        Thread {
            val dir = File(cacheDir, "recibido").apply { mkdirs() }
            val files = JSONArray(); var malos = 0
            for (u in uris.take(100)) try {
                var name = "archivo"
                try { contentResolver.query(u, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) name = it.getString(0) ?: name } } catch (_: Exception) {}
                val mime = contentResolver.getType(u) ?: i.type ?: "application/octet-stream"
                val id = java.util.UUID.randomUUID().toString(); val f = File(dir, id)
                contentResolver.openInputStream(u)!!.use { inp -> f.outputStream().use { out ->
                    val b = ByteArray(65536); var n = 0L
                    while (true) { val k = inp.read(b); if (k < 0) break; n += k; if (n > TOPE) throw IllegalStateException("grande"); out.write(b, 0, k) }
                } }
                files.put(JSONObject().put("id", id).put("name", Archivos.limpio(name)).put("mime", mime).put("size", f.length()))
            } catch (_: Exception) { malos++ }
            if (malos > 0) decir(if (malos == 1) "Un archivo no se pudo leer o pasa de 100 MB." else "$malos archivos no se pudieron leer o pasan de 100 MB.")
            if (files.length() == 0 && texto.isBlank()) return@Thread
            synchronized(this) {
                val lista = try { JSONArray(prefs.getString("recibido", "[]")) } catch (_: Exception) { JSONArray() }
                prefs.edit().putString("recibido", lista.put(JSONObject().put("text", texto).put("subject", asunto).put("files", files)).toString()).commit()
            }
            avisarWeb()
        }.start()
    }

    /* ---------- vista previa de un enlace: se pide a la propia página ---------- */

    private fun traer(url: String, max: Int): Pair<ByteArray, String>? {
        var u = URL(url)
        repeat(6) {
            if (u.protocol != "https") return null
            // Un enlace no puede usar Atlas para mirar la red de tu casa.
            if (InetAddress.getAllByName(u.host).any { it.isLoopbackAddress || it.isSiteLocalAddress || it.isLinkLocalAddress || it.isAnyLocalAddress || (it.address.size == 16 && it.address[0].toInt() and 0xfe == 0xfc) }) return null
            val c = u.openConnection() as HttpURLConnection
            c.instanceFollowRedirects = false; c.connectTimeout = 6000; c.readTimeout = 6000
            c.setRequestProperty("User-Agent", "Mozilla/5.0 (compatible; Atlas)"); c.setRequestProperty("Accept-Language", "es,en;q=0.6")
            try {
                if (c.responseCode in 300..399) { u = URL(u, c.getHeaderField("Location") ?: return null); return@repeat }
                if (c.responseCode != 200) return null
                val out = ByteArrayOutputStream(); val b = ByteArray(16384)
                c.inputStream.use { while (out.size() < max) { val n = it.read(b); if (n < 0) break; out.write(b, 0, n) } }
                base = u
                return out.toByteArray() to (c.contentType ?: "")
            } finally { c.disconnect() }
        }
        return null
    }
    private var base: URL? = null

    @Synchronized private fun leerEnlace(url: String): JSONObject? {
        val (raw, tipo) = traer(url, 700_000) ?: return null
        if (!tipo.contains("html", true)) return null
        val cs = Regex("charset=\"?([\\w-]+)", RegexOption.IGNORE_CASE).find(tipo + String(raw, 0, minOf(raw.size, 2048), Charsets.ISO_8859_1))?.groupValues?.get(1)
        val h = String(raw, try { charset(cs ?: "utf-8") } catch (_: Exception) { Charsets.UTF_8 })
        val pagina = base!!
        fun limpio(t: String?, n: Int) = Html.fromHtml(t ?: "", Html.FROM_HTML_MODE_LEGACY).toString().replace(Regex("\\s+"), " ").trim().take(n)
        val metas = Regex("<meta\\s[^>]*>", RegexOption.IGNORE_CASE).findAll(h).map { it.value }.toList()
        fun attr(tag: String, k: String) = Regex("\\b$k\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)')", RegexOption.IGNORE_CASE).find(tag)?.let { it.groupValues[1].ifEmpty { it.groupValues[2] } }
        fun meta(vararg ks: String) = ks.firstNotNullOfOrNull { k -> metas.firstOrNull { (attr(it, "property") ?: attr(it, "name")).equals(k, true) }?.let { attr(it, "content") }?.ifBlank { null } }
        val titulo = limpio(meta("og:title", "twitter:title") ?: Regex("<title[^>]*>([\\s\\S]*?)</title>", RegexOption.IGNORE_CASE).find(h)?.groupValues?.get(1), 160)
        val img = meta("og:image", "twitter:image")?.let { try { traer(URL(pagina, limpio(it, 2000)).toString(), 4_000_000) } catch (_: Exception) { null } }
        return JSONObject().put("title", titulo).put("text", limpio(meta("og:description", "description"), 300)).put("site", limpio(meta("og:site_name"), 60).ifBlank { pagina.host.removePrefix("www.") })
            .put("image", if (img != null && img.second.startsWith("image/")) "data:${img.second.substringBefore(';')};base64," + Base64.encodeToString(img.first, Base64.NO_WRAP) else "")
    }

    /* ---------- atrás ---------- */

    private fun leaveOnSecondBack(msg: String) {
        val now = System.currentTimeMillis()
        if (now - lastBack < 2000) finish()
        else { lastBack = now; Toast.makeText(this, msg, Toast.LENGTH_SHORT).show() }
    }

    @Deprecated("Deprecated in Java")
    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        if (velo != null) { moveTaskToBack(true); return }
        if (!pageReady) { plainBack(); return }
        web.evaluateJavascript("(function(){try{return window.AtlasBack?window.AtlasBack():'none'}catch(e){return 'none'}})()") { r ->
            if (r == null || r.contains("none")) plainBack()
        }
    }

    private fun plainBack() {
        if (web.canGoBack()) web.goBack() else leaveOnSecondBack("Toca atrás otra vez para cerrar Atlas")
    }

    /* ---------- actualización del shell ---------- */

    private fun checkUpdate() = Thread {
        if (!BuildConfig.DE_PRUEBA) try {
            val c = java.net.URL(REPO_RELEASES).openConnection() as java.net.HttpURLConnection
            c.setRequestProperty("Accept", "application/vnd.github+json"); c.connectTimeout = 8000; c.readTimeout = 8000
            val list = JSONArray(c.inputStream.bufferedReader().readText())
            var best = BuildConfig.VERSION_CODE
            var url: String? = null
            for (i in 0 until list.length()) {
                val r = list.getJSONObject(i)
                if (r.optBoolean("draft") || r.optBoolean("prerelease")) continue
                val n = r.getString("tag_name").takeIf { it.startsWith("android-") }?.substringAfter("android-")?.toIntOrNull() ?: continue
                if (n <= best) continue
                val assets = r.getJSONArray("assets")
                val apk = (0 until assets.length()).map { assets.getJSONObject(it) }.firstOrNull { it.getString("name") == "Atlas.apk" } ?: continue
                best = n; url = apk.getString("browser_download_url")
            }
            val found = url ?: return@Thread
            val askedAt = prefs.getLong("asked-$best", 0L)
            if (System.currentTimeMillis() - askedAt < 86_400_000L) return@Thread
            runOnUiThread {
                prefs.edit().putLong("asked-$best", System.currentTimeMillis()).apply()
                AlertDialog.Builder(this).setTitle("Nueva versión de Atlas")
                    .setMessage("Hay una versión nueva de la app. ¿Instalarla ahora? Tus notas guardadas se quedan como están.")
                    .setPositiveButton("Instalar") { _, _ -> install(found) }.setNegativeButton("Después", null).show()
            }
        } catch (_: Exception) {}
    }.start()

    private fun install(url: String) {
        Toast.makeText(this, "Descargando la actualización…", Toast.LENGTH_SHORT).show()
        Thread {
            try {
                val pi = packageManager.packageInstaller
                val id = pi.createSession(PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL))
                pi.openSession(id).use { s ->
                    val c = java.net.URL(url).openConnection() as java.net.HttpURLConnection; c.instanceFollowRedirects = true
                    c.inputStream.use { inp -> s.openWrite("atlas.apk", 0, -1).use { out -> inp.copyTo(out); s.fsync(out) } }
                    val back = Intent(this, MainActivity::class.java).setAction("atlas.INSTALL")
                    val pend = PendingIntent.getActivity(this, 1, back, PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
                    s.commit(pend.intentSender)
                }
            } catch (e: Exception) { runOnUiThread { Toast.makeText(this, "No se pudo actualizar: ${e.message}", Toast.LENGTH_LONG).show() } }
        }.start()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (intent.action == "atlas.INSTALL") {
            when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, -999)) {
                PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                    @Suppress("DEPRECATION") val confirm = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
                    if (confirm != null) startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                }
                PackageInstaller.STATUS_SUCCESS -> {}
                else -> Toast.makeText(this, "La actualización no se instaló: " + (intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: ""), Toast.LENGTH_LONG).show()
            }
            return
        }
        recibir(intent)
        val h = destino(intent) ?: return
        if (pageReady) js("window.AtlasOpen?window.AtlasOpen('$h'):(location.hash='$h')") else web.loadUrl(home + h)
    }

    override fun onPause() {
        super.onPause()
        CookieManager.getInstance().flush()
    }

    override fun onSaveInstanceState(out: Bundle) { super.onSaveInstanceState(out); web.saveState(out) }
}
