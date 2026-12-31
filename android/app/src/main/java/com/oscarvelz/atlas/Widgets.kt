package com.oscarvelz.atlas

import android.app.Activity
import android.app.AlertDialog
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Paint
import android.net.Uri
import android.os.Bundle
import android.util.Base64
import android.view.View
import android.widget.RemoteViews
import android.widget.RemoteViewsService
import org.json.JSONArray
import org.json.JSONObject

/**
 * Dos widgets: la lista de bundles y las notas de un bundle. La web manda sus
 * datos ya ordenados (setWidgets); aquí solo se pintan. Tocar algo abre Atlas
 * en ese sitio.
 */
object Widgets {
    fun prefs(c: Context) = c.getSharedPreferences("atlas-widgets", Context.MODE_PRIVATE)
    fun datos(c: Context): List<JSONObject> = try { JSONArray(prefs(c).getString("datos", "[]")).let { a -> (0 until a.length()).map { a.getJSONObject(it) } } } catch (_: Exception) { emptyList() }
    fun ids(c: Context, k: Class<*>): IntArray = AppWidgetManager.getInstance(c).getAppWidgetIds(ComponentName(c, k))
    fun puestos(c: Context) = ids(c, WidgetBundles::class.java).size + ids(c, WidgetNotas::class.java).size

    fun guardar(c: Context, json: String) {
        prefs(c).edit().putString("datos", JSONArray(json).toString()).commit()
        pintar(c)
    }
    fun pintar(c: Context) {
        val m = AppWidgetManager.getInstance(c)
        for (id in ids(c, WidgetBundles::class.java)) bundles(c, m, id)
        for (id in ids(c, WidgetNotas::class.java)) notas(c, m, id)
    }

    fun icono(b: JSONObject?): android.graphics.Bitmap? = try { Base64.decode(b?.optString("icon") ?: "", Base64.DEFAULT).let { BitmapFactory.decodeByteArray(it, 0, it.size) } } catch (_: Exception) { null }

    private fun base(c: Context, id: Int, tipo: String): RemoteViews = RemoteViews(c.packageName, R.layout.widget).apply {
        if (prefs(c).getBoolean("claro-$id", false)) setInt(R.id.raiz, "setBackgroundResource", R.drawable.widget_transparente)
        else setInt(R.id.raiz, "setBackgroundResource", R.drawable.widget_fondo)
        // Cada widget necesita su propia dirección, o Android reutiliza la lista de otro.
        setRemoteAdapter(R.id.lista, Intent(c, WidgetService::class.java).putExtra("tipo", tipo).putExtra("id", id).setData(Uri.parse("atlas://$tipo/$id")))
        setEmptyView(R.id.lista, R.id.vacio)
        val plantilla = Intent(c, MainActivity::class.java).setAction("atlas.WIDGET").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val mutable = if (android.os.Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
        setPendingIntentTemplate(R.id.lista, PendingIntent.getActivity(c, 800_000 + id, plantilla, mutable or PendingIntent.FLAG_UPDATE_CURRENT))
    }

    private fun bundles(c: Context, m: AppWidgetManager, id: Int) {
        val v = base(c, id, "bundles")
        v.setTextViewText(R.id.titulo, "Atlas")
        v.setImageViewResource(R.id.icono, R.mipmap.ic_launcher)
        v.setViewVisibility(R.id.mas, View.GONE)
        v.setTextViewText(R.id.vacio, "Abre Atlas y tus bundles saldrán aquí.")
        v.setOnClickPendingIntent(R.id.cabecera, Avisos.abrir(c, "#/", 700_000))
        m.updateAppWidget(id, v)
        m.notifyAppWidgetViewDataChanged(id, R.id.lista)
    }

    private fun notas(c: Context, m: AppWidgetManager, id: Int) {
        val elegido = prefs(c).getInt("bundle-$id", -1)
        val b = datos(c).firstOrNull { it.optInt("id") == elegido }
        val v = base(c, id, "notas")
        val elegir = PendingIntent.getActivity(c, 600_000 + id, Intent(c, WidgetAjustes::class.java).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id).putExtra("tipo", "notas").setData(Uri.parse("atlas://ajustes/$id")), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        if (b == null) {
            v.setTextViewText(R.id.titulo, if (elegido < 0) "Elige un bundle" else "Ese bundle ya no está")
            v.setImageViewResource(R.id.icono, R.mipmap.ic_launcher)
            v.setTextViewText(R.id.vacio, "Toca arriba para elegir cuál se ve aquí.")
            v.setViewVisibility(R.id.mas, View.GONE)
            v.setOnClickPendingIntent(R.id.cabecera, elegir)
        } else {
            v.setTextViewText(R.id.titulo, b.optString("name"))
            icono(b)?.let { v.setImageViewBitmap(R.id.icono, it) }
            v.setTextViewText(R.id.vacio, "Este bundle está vacío.")
            v.setViewVisibility(R.id.mas, View.VISIBLE)
            v.setOnClickPendingIntent(R.id.cabecera, Avisos.abrir(c, "#/bundle/$elegido", 710_000 + id))
            v.setOnClickPendingIntent(R.id.mas, Avisos.abrir(c, "#/nueva/$elegido", 720_000 + id))
        }
        m.updateAppWidget(id, v)
        m.notifyAppWidgetViewDataChanged(id, R.id.lista)
    }

    fun olvidar(c: Context, ids: IntArray) = prefs(c).edit().apply { ids.forEach { remove("bundle-$it"); remove("claro-$it") } }.apply()
}

class WidgetBundles : AppWidgetProvider() {
    override fun onUpdate(c: Context, m: AppWidgetManager, ids: IntArray) = Widgets.pintar(c)
    override fun onDeleted(c: Context, ids: IntArray) = Widgets.olvidar(c, ids)
}
class WidgetNotas : AppWidgetProvider() {
    override fun onUpdate(c: Context, m: AppWidgetManager, ids: IntArray) = Widgets.pintar(c)
    override fun onDeleted(c: Context, ids: IntArray) = Widgets.olvidar(c, ids)
}

class WidgetService : RemoteViewsService() {
    override fun onGetViewFactory(i: Intent): RemoteViewsService.RemoteViewsFactory = Filas(applicationContext, i.getStringExtra("tipo") ?: "bundles", i.getIntExtra("id", 0))

    private class Filas(val c: Context, val tipo: String, val id: Int) : RemoteViewsService.RemoteViewsFactory {
        private var filas: List<JSONObject> = emptyList()
        private var bundle = -1
        override fun onCreate() {}
        override fun onDataSetChanged() {
            val d = Widgets.datos(c)
            bundle = Widgets.prefs(c).getInt("bundle-$id", -1)
            filas = if (tipo == "bundles") d else d.firstOrNull { it.optInt("id") == bundle }?.optJSONArray("notes")?.let { a -> (0 until a.length()).map { a.getJSONObject(it) } } ?: emptyList()
        }
        override fun getCount() = filas.size
        override fun getViewAt(p: Int): RemoteViews {
            val v = RemoteViews(c.packageName, R.layout.widget_fila)
            val f = filas.getOrNull(p) ?: return v
            val hash: String
            if (tipo == "bundles") {
                v.setTextViewText(R.id.nombre, f.optString("name"))
                v.setTextViewText(R.id.detalle, f.optInt("count").let { if (it == 1) "1 nota" else "$it notas" })
                v.setViewVisibility(R.id.detalle, View.VISIBLE)
                v.setViewVisibility(R.id.dibujo, View.VISIBLE)
                v.setViewVisibility(R.id.marca, View.GONE)
                Widgets.icono(f)?.let { v.setImageViewBitmap(R.id.dibujo, it) }
                hash = "#/bundle/${f.optInt("id")}"
            } else {
                val hecha = f.optBoolean("done")
                v.setTextViewText(R.id.nombre, f.optString("title"))
                v.setInt(R.id.nombre, "setPaintFlags", if (hecha) Paint.STRIKE_THRU_TEXT_FLAG or Paint.ANTI_ALIAS_FLAG else Paint.ANTI_ALIAS_FLAG)
                v.setTextViewText(R.id.detalle, f.optString("text"))
                v.setViewVisibility(R.id.detalle, if (f.optString("text").isBlank()) View.GONE else View.VISIBLE)
                v.setViewVisibility(R.id.dibujo, View.GONE)
                val color = f.optString("color")
                v.setViewVisibility(R.id.marca, if (color.isBlank()) View.GONE else View.VISIBLE)
                if (color.isNotBlank()) try { v.setInt(R.id.marca, "setColorFilter", Color.parseColor(color)) } catch (_: Exception) {}
                hash = "#/bundle/$bundle/nota/${f.optInt("id")}"
            }
            v.setOnClickFillInIntent(R.id.fila, Intent().putExtra(MainActivity.HASH, hash))
            return v
        }
        override fun getLoadingView(): RemoteViews? = null
        override fun getViewTypeCount() = 1
        override fun getItemId(p: Int) = p.toLong()
        override fun hasStableIds() = false
        override fun onDestroy() {}
    }
}

/** Qué bundle enseña un widget y con qué fondo. */
class WidgetAjustes : Activity() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        setResult(RESULT_CANCELED)
        val id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
        if (id == AppWidgetManager.INVALID_APPWIDGET_ID) return finish()
        val notas = AppWidgetManager.getInstance(this).getAppWidgetInfo(id)?.provider?.className == WidgetNotas::class.java.name
        val datos = Widgets.datos(this)
        if (notas && datos.isEmpty()) {
            AlertDialog.Builder(this).setTitle("Atlas").setMessage("Abre Atlas una vez para que el widget conozca tus bundles.").setPositiveButton("Entendido", null).setOnDismissListener { finish() }.show()
            return
        }
        if (notas) AlertDialog.Builder(this).setTitle("¿Qué bundle se ve aquí?").setItems(datos.map { it.optString("name") }.toTypedArray()) { _, i ->
            Widgets.prefs(this).edit().putInt("bundle-$id", datos[i].optInt("id")).commit(); fondo(id)
        }.setOnCancelListener { finish() }.show() else fondo(id)
    }
    private fun fondo(id: Int) {
        AlertDialog.Builder(this).setTitle("¿Con qué fondo?").setItems(arrayOf("Papel", "Transparente")) { _, i ->
            Widgets.prefs(this).edit().putBoolean("claro-$id", i == 1).commit()
            Widgets.pintar(this)
            setResult(RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)); finish()
        }.setOnCancelListener { finish() }.show()
    }
}
