package com.oscarvelz.atlas

import android.content.ContentProvider
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.Environment
import android.os.ParcelFileDescriptor
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import java.io.File
import java.io.FileNotFoundException

/**
 * Presta a otra app un archivo concreto de la carpeta temporal: la foto que
 * toma la cámara, o lo que la persona comparte o abre. Nadie entra sin el
 * permiso que Atlas da para esa dirección.
 */
class Archivos : ContentProvider() {
    companion object {
        const val AUTORIDAD = "com.oscarvelz.atlas.archivos"
        fun limpio(name: String) = name.replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"), "_").trim('.', ' ').takeLast(120).ifBlank { "atlas" }
        fun nuevo(c: Context, zona: String, name: String): File {
            val dir = File(File(c.cacheDir, zona), java.util.UUID.randomUUID().toString()).apply { mkdirs() }
            return File(dir, limpio(name))
        }
        fun uri(c: Context, f: File): Uri = Uri.Builder().scheme("content").authority(AUTORIDAD).apply { f.relativeTo(c.cacheDir).path.split('/').forEach { appendPath(it) } }.build()

        /** Borra lo temporal de hace más de un día. */
        fun barrer(c: Context) {
            for (zona in listOf("saliente", "camara", "recibido")) File(c.cacheDir, zona).listFiles()?.forEach { if (System.currentTimeMillis() - it.lastModified() > 86_400_000L) it.deleteRecursively() }
        }

        /** Copia un archivo a Descargas (o a una carpeta dentro). */
        fun aDescargas(c: Context, f: File, name: String, mime: String, carpeta: String) {
            val v = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, limpio(name)); put(MediaStore.Downloads.MIME_TYPE, mime)
                put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + carpeta); put(MediaStore.Downloads.IS_PENDING, 1)
            }
            val u = c.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v) ?: throw IllegalStateException("sin destino")
            try {
                (c.contentResolver.openOutputStream(u) ?: throw IllegalStateException("sin salida")).use { out -> f.inputStream().use { it.copyTo(out) } }
                c.contentResolver.update(u, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
            } catch (e: Exception) { c.contentResolver.delete(u, null, null); throw e }
        }

        private const val PREFIJO = "atlas-automatico-"
        /** Respaldos automáticos que esta instalación guardó, el más nuevo primero. */
        fun respaldos(c: Context): List<Uri> {
            val out = ArrayList<Uri>()
            c.contentResolver.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI, arrayOf(MediaStore.Downloads._ID), "${MediaStore.Downloads.DISPLAY_NAME} LIKE ? AND ${MediaStore.Downloads.IS_PENDING}=0",
                arrayOf("$PREFIJO%"), "${MediaStore.Downloads.DATE_ADDED} DESC, ${MediaStore.Downloads._ID} DESC")?.use { while (it.moveToNext()) out += ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, it.getLong(0)) }
            return out
        }
        fun conservar(c: Context, n: Int) { for (u in respaldos(c).drop(n)) try { c.contentResolver.delete(u, null, null) } catch (_: Exception) {} }
    }

    private fun file(u: Uri): File {
        val raiz = context!!.cacheDir.canonicalFile
        val f = File(raiz, u.pathSegments.joinToString("/")).canonicalFile
        if (u.pathSegments.firstOrNull() !in listOf("saliente", "camara") || !f.path.startsWith(raiz.path + "/")) throw FileNotFoundException()
        return f
    }
    override fun onCreate() = true
    override fun openFile(u: Uri, mode: String): ParcelFileDescriptor = ParcelFileDescriptor.open(file(u), ParcelFileDescriptor.parseMode(mode))
    override fun getType(u: Uri): String = MimeTypeMap.getSingleton().getMimeTypeFromExtension(file(u).extension.lowercase()) ?: "application/octet-stream"
    override fun query(u: Uri, p: Array<String>?, s: String?, a: Array<String>?, o: String?): Cursor {
        val f = file(u); val cols = p ?: arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
        return MatrixCursor(cols).apply { addRow(cols.map { when (it) { OpenableColumns.DISPLAY_NAME -> f.name; OpenableColumns.SIZE -> f.length(); else -> null } }) }
    }
    override fun insert(u: Uri, v: ContentValues?): Uri? = null
    override fun delete(u: Uri, s: String?, a: Array<String>?) = 0
    override fun update(u: Uri, v: ContentValues?, s: String?, a: Array<String>?) = 0
}
