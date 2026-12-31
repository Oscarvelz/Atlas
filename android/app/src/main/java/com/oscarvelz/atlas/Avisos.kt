package com.oscarvelz.atlas

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * Los avisos con la app cerrada. La web manda la lista entera cada vez que
 * cambia (setReminders); aquí se guarda, se pone una sola alarma para el
 * próximo aviso y, al sonar, se atienden todos los que ya tocaban.
 *
 * Lo que la persona responde en la notificación («Hecha», «En 10 minutos»)
 * espera en una cola hasta que la web la recoge con takeActions().
 */
object Avisos {
    private const val DISCRETO = "discretos"
    private const val NORMAL = "normales"
    private const val ALARMA = "alarmas"
    const val SONAR = "atlas.SONAR"
    const val HECHA = "atlas.HECHA"
    const val POSPONER = "atlas.POSPONER"
    const val FIJA = "atlas.FIJA"

    private fun prefs(c: Context) = c.getSharedPreferences("atlas-avisos", Context.MODE_PRIVATE)
    private fun lista(c: Context) = leer(prefs(c).getString("lista", null))
    private fun leer(s: String?): JSONArray = try { JSONArray(s ?: "[]") } catch (_: Exception) { JSONArray() }
    private fun JSONArray.objetos() = (0 until length()).mapNotNull { optJSONObject(it) }
    private fun JSONArray.numeros() = (0 until length()).map { optInt(it) }

    private data class Aviso(val nota: Int, val bundle: Int, val titulo: String, val texto: String, val donde: String,
                             val at: Long, val repite: String, val dias: List<Int>, val nivel: String) {
        /** La primera vez que suena después de un momento dado; null si ya no vuelve. */
        fun despuesDe(t: Long): Long? = if (at > t) at else siguiente(at, repite, t, dias)
    }

    /** Misma cuenta que nextReminder() en la web (src/api.ts). */
    fun siguiente(at: Long, repite: String, despues: Long, dias: List<Int>, zona: ZoneId = ZoneId.systemDefault()): Long? {
        if (repite !in listOf("diaria", "semanal", "mensual", "anual")) return null
        fun ms(d: LocalDateTime) = d.atZone(zona).toInstant().toEpochMilli()
        val base = LocalDateTime.ofInstant(Instant.ofEpochMilli(at), zona)
        if (dias.isNotEmpty() && (repite == "semanal" || repite == "mensual")) {
            val desde = LocalDateTime.ofInstant(Instant.ofEpochMilli(maxOf(at, despues)), zona).toLocalDate()
            for (k in 0L..63L) {
                val f = desde.plusDays(k)
                val toca = if (repite == "semanal") f.dayOfWeek.value % 7 in dias else dias.any { minOf(it, f.lengthOfMonth()) == f.dayOfMonth }
                val m = ms(f.atTime(base.hour, base.minute))
                if (toca && m > despues && m > at) return m
            }
        }
        for (k in 1L..5000L) {
            val d = when (repite) { "diaria" -> base.plusDays(k); "semanal" -> base.plusWeeks(k); "mensual" -> base.plusMonths(k); else -> base.plusYears(k) }
            if (ms(d) > despues) return ms(d)
        }
        return null
    }

    private fun todos(c: Context): List<Aviso> {
        fun uno(n: JSONObject, r: JSONObject) = Aviso(n.optInt("note"), n.optInt("bundle"), n.optString("title"), n.optString("text"), n.optString("where"),
            r.optLong("at"), r.optString("repeat"), r.optJSONArray("days")?.numeros() ?: emptyList(), r.optString("level", "normal"))
        val propios = lista(c).objetos().flatMap { n -> (n.optJSONArray("at") ?: JSONArray()).objetos().map { uno(n, it) } }
        return propios + leer(prefs(c).getString("pospuestos", null)).objetos().map { uno(it, it) }
    }

    /** La web mandó la lista de ahora. */
    @Synchronized fun guardar(c: Context, json: String) {
        atender(c)
        val p = prefs(c).edit().putString("lista", JSONArray(json).toString()).putLong("ultimo", System.currentTimeMillis())
        // Lo pospuesto ya viene dentro de la lista, si la web recogió la cola.
        if (leer(prefs(c).getString("cola", null)).length() == 0) p.remove("pospuestos")
        p.commit()
        fijar(c)
        programar(c)
    }

    /** Hace sonar lo que tocaba desde la última vez, aunque el teléfono estuviera apagado. */
    @Synchronized fun atender(c: Context) {
        val ahora = System.currentTimeMillis()
        val ultimo = minOf(prefs(c).getLong("ultimo", ahora), ahora)
        for (a in todos(c)) {
            var toca = a.despuesDe(ultimo) ?: continue
            if (toca > ahora) continue
            // Si se saltó varias veces, cuenta la más reciente.
            while (true) { val otra = a.despuesDe(toca) ?: break; if (otra > ahora) break; toca = otra }
            sonar(c, a, toca)
        }
        val quedan = leer(prefs(c).getString("pospuestos", null)).objetos().filter { it.optLong("at") > ahora }
        prefs(c).edit().putLong("ultimo", ahora).putString("pospuestos", JSONArray(quedan).toString()).commit()
    }

    @Synchronized fun programar(c: Context) {
        val am = c.getSystemService(AlarmManager::class.java)
        val pi = PendingIntent.getBroadcast(c, 1, Intent(c, AvisosReceiver::class.java).setAction(SONAR), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val ahora = System.currentTimeMillis()
        val (a, cuando) = todos(c).mapNotNull { x -> x.despuesDe(ahora)?.let { x to it } }.minByOrNull { it.second } ?: run { am.cancel(pi); return }
        try {
            if (Build.VERSION.SDK_INT >= 31 && !am.canScheduleExactAlarms()) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, cuando, pi)
            else if (a.nivel == "alarma") am.setAlarmClock(AlarmManager.AlarmClockInfo(cuando, abrir(c, "#/bundle/${a.bundle}/nota/${a.nota}", 900_000)), pi)
            else am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, cuando, pi)
        } catch (_: SecurityException) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, cuando, pi)
        }
    }

    /* ---------- notificaciones ---------- */

    private fun canales(c: Context) {
        val nm = c.getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(ALARMA) != null) return
        nm.createNotificationChannel(NotificationChannel(DISCRETO, "Discretos y notas fijas", NotificationManager.IMPORTANCE_LOW).apply { description = "Aparecen sin sonido." })
        nm.createNotificationChannel(NotificationChannel(NORMAL, "Recordatorios", NotificationManager.IMPORTANCE_HIGH).apply { description = "Suenan una vez." })
        nm.createNotificationChannel(NotificationChannel(ALARMA, "Alarmas", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Suenan hasta que las atiendes."
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 500, 300, 500)
            setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM),
                AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
        })
    }

    fun abrir(c: Context, hash: String, code: Int): PendingIntent =
        PendingIntent.getActivity(c, code, Intent(c, MainActivity::class.java).setAction("atlas.ABRIR.$hash").putExtra(MainActivity.HASH, hash)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    private fun boton(c: Context, accion: String, a: Aviso, desde: Long, minutos: Int, texto: String): Notification.Action {
        val i = Intent(c, AvisosReceiver::class.java).setAction(accion).putExtra("nota", a.nota).putExtra("bundle", a.bundle).putExtra("titulo", a.titulo)
            .putExtra("texto", a.texto).putExtra("donde", a.donde).putExtra("nivel", a.nivel).putExtra("desde", desde).putExtra("minutos", minutos)
        val code = a.nota * 8 + when { accion == HECHA -> 0; minutos == 10 -> 1; else -> 2 }
        return Notification.Action.Builder(null as Icon?, texto, PendingIntent.getBroadcast(c, code, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)).build()
    }

    private fun sonar(c: Context, a: Aviso, toca: Long) {
        canales(c)
        val alarma = a.nivel == "alarma"
        val tarde = System.currentTimeMillis() - toca > 120_000
        val hora = LocalDateTime.ofInstant(Instant.ofEpochMilli(toca), ZoneId.systemDefault()).format(DateTimeFormatter.ofPattern("d MMM, HH:mm", Locale("es")))
        val b = Notification.Builder(c, when (a.nivel) { "alarma" -> ALARMA; "silencioso" -> DISCRETO; else -> NORMAL })
            .setSmallIcon(R.drawable.ic_aviso).setColor(c.getColor(R.color.ic_bg))
            .setContentTitle(a.titulo).setContentText(a.texto.ifBlank { a.donde })
            .setSubText(if (tarde) "Era el $hora" else a.donde)
            .setStyle(Notification.BigTextStyle().bigText(a.texto.ifBlank { a.donde }))
            .setCategory(if (alarma) Notification.CATEGORY_ALARM else Notification.CATEGORY_REMINDER)
            .setContentIntent(abrir(c, "#/bundle/${a.bundle}/nota/${a.nota}", a.nota)).setAutoCancel(true).setOngoing(alarma).setWhen(toca).setShowWhen(true)
            .addAction(boton(c, HECHA, a, toca, 0, "Hecha")).addAction(boton(c, POSPONER, a, toca, 10, "En 10 min")).addAction(boton(c, POSPONER, a, toca, 1440, "Mañana"))
        val n = b.build()
        // Una alarma repite su sonido hasta que se toca.
        if (alarma) n.flags = n.flags or Notification.FLAG_INSISTENT
        c.getSystemService(NotificationManager::class.java).notify("aviso", a.nota, n)
    }

    /** Notas «permanentes»: se quedan en las notificaciones hasta marcarlas hechas. */
    @Synchronized fun fijar(c: Context) {
        canales(c)
        val nm = c.getSystemService(NotificationManager::class.java)
        val antes = prefs(c).getStringSet("fijas", emptySet()) ?: emptySet()
        val ahora = lista(c).objetos().filter { it.optBoolean("fixed") }
        for (n in ahora) {
            val a = Aviso(n.optInt("note"), n.optInt("bundle"), n.optString("title"), n.optString("text"), n.optString("where"), 0, "", emptyList(), "silencioso")
            val vuelve = PendingIntent.getBroadcast(c, a.nota, Intent(c, AvisosReceiver::class.java).setAction(FIJA), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            nm.notify("fija", a.nota, Notification.Builder(c, DISCRETO).setSmallIcon(R.drawable.ic_aviso).setColor(c.getColor(R.color.ic_bg))
                .setContentTitle(a.titulo).setContentText(a.texto.ifBlank { a.donde }).setSubText(a.donde).setStyle(Notification.BigTextStyle().bigText(a.texto.ifBlank { a.donde }))
                .setContentIntent(abrir(c, "#/bundle/${a.bundle}/nota/${a.nota}", a.nota)).setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false)
                .setDeleteIntent(vuelve).addAction(boton(c, HECHA, a, 0, 0, "Hecha")).build())
        }
        val claves = ahora.map { it.optInt("note").toString() }.toSet()
        for (k in antes - claves) nm.cancel("fija", k.toInt())
        prefs(c).edit().putStringSet("fijas", claves).apply()
    }

    /* ---------- respuestas ---------- */

    private fun encolar(c: Context, o: JSONObject) {
        val cola = leer(prefs(c).getString("cola", null)).put(o)
        prefs(c).edit().putString("cola", cola.toString()).commit()
    }

    @Synchronized fun recoger(c: Context): String {
        val cola = prefs(c).getString("cola", null) ?: "[]"
        prefs(c).edit().remove("cola").commit()
        return cola
    }

    @Synchronized fun responder(c: Context, i: Intent) {
        val nota = i.getIntExtra("nota", -1)
        if (nota < 0) return
        val nm = c.getSystemService(NotificationManager::class.java)
        nm.cancel("aviso", nota)
        val ahora = System.currentTimeMillis()
        if (i.action == HECHA) {
            nm.cancel("fija", nota)
            encolar(c, JSONObject().put("type", "hecha").put("note", nota).put("from", i.getLongExtra("desde", 0)).put("at", 0))
            // Mientras la web no lo sepa, aquí deja de insistir; lo que se repite sigue.
            val nueva = lista(c).objetos().map { n ->
                if (n.optInt("note") == nota) {
                    n.put("fixed", false)
                    n.put("at", JSONArray((n.optJSONArray("at") ?: JSONArray()).objetos().filter { it.optLong("at") > ahora || it.optString("repeat") != "ninguna" }))
                }
                n
            }
            prefs(c).edit().putString("lista", JSONArray(nueva).toString()).commit()
            fijar(c)
        } else {
            val at = ahora + i.getIntExtra("minutos", 10) * 60_000L
            encolar(c, JSONObject().put("type", "posponer").put("note", nota).put("from", i.getLongExtra("desde", 0)).put("at", at))
            val p = leer(prefs(c).getString("pospuestos", null)).put(JSONObject().put("note", nota).put("bundle", i.getIntExtra("bundle", 0)).put("title", i.getStringExtra("titulo"))
                .put("text", i.getStringExtra("texto")).put("where", i.getStringExtra("donde")).put("level", i.getStringExtra("nivel")).put("repeat", "ninguna").put("at", at))
            prefs(c).edit().putString("pospuestos", p.toString()).commit()
        }
        programar(c)
        MainActivity.viva?.get()?.avisarWeb()
    }
}

/** La alarma, los botones de la notificación y el reinicio del teléfono. */
class AvisosReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        when (i.action) {
            Avisos.HECHA, Avisos.POSPONER -> Avisos.responder(c, i)
            Avisos.FIJA -> Avisos.fijar(c)
            else -> { Avisos.atender(c); Avisos.fijar(c); Avisos.programar(c) }
        }
    }
}
