package io.novelbox.android

import android.content.Context
import android.util.Log
import net.zetetic.database.sqlcipher.SQLiteDatabase
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean

data class VaultSearchHit(
    val bookId: String,
    val chapterId: String,
    val sceneNodeId: String,
    val snippet: String
)

/**
 * Thread-safe SQLCipher 4 AES-256 + FTS5 encrypted local vault database.
 *
 * Schema:
 * - kv_store(k TEXT PRIMARY KEY, v TEXT NOT NULL, updated_at INTEGER NOT NULL)
 * - fts_scenes USING fts5(book_id UNINDEXED, chapter_id UNINDEXED, scene_node_id UNINDEXED,
 *                         chapter_title, prose, tokenize='unicode61')
 */
class VaultDatabaseHelper(
    context: Context,
    private val secretManager: KeystoreSecretManager
) {

    private val appContext: Context = context.applicationContext
    private val dbLock = Any()

    @Volatile
    private var database: SQLiteDatabase? = null

    @Volatile
    private var fts5Ready: Boolean = false

    private fun ensureOpen(): SQLiteDatabase {
        val current = database
        if (current != null && current.isOpen) {
            return current
        }

        ensureNativeLibraryLoaded()

        val dbFile: File = appContext.getDatabasePath(DATABASE_NAME)
        dbFile.parentFile?.let { parent ->
            if (!parent.exists()) {
                parent.mkdirs()
            }
        }

        val passphrase = secretManager.getOrCreateVaultPassphrase()
        val db = try {
            SQLiteDatabase.openOrCreateDatabase(
                dbFile,
                passphrase,
                null,
                null,
                null
            )
        } finally {
            passphrase.fill(0)
        }

        configureAndMigrate(db)
        database = db
        return db
    }

    private fun configureAndMigrate(db: SQLiteDatabase) {
        try {
            db.rawQuery("PRAGMA journal_mode = WAL;", null).use { cursor ->
                cursor.moveToFirst()
            }
        } catch (e: Exception) {
            Log.w(TAG, "Unable to enable WAL mode", e)
        }
        db.execSQL("PRAGMA foreign_keys = ON;")
        db.execSQL("PRAGMA synchronous = NORMAL;")

        db.beginTransaction()
        try {
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS kv_store (
                    k TEXT PRIMARY KEY,
                    v TEXT NOT NULL,
                    updated_at INTEGER NOT NULL
                )
                """.trimIndent()
            )
            db.execSQL(
                """
                CREATE VIRTUAL TABLE IF NOT EXISTS fts_scenes USING fts5(
                    book_id UNINDEXED,
                    chapter_id UNINDEXED,
                    scene_node_id UNINDEXED,
                    chapter_title,
                    prose,
                    tokenize='unicode61'
                )
                """.trimIndent()
            )
            db.setTransactionSuccessful()
            fts5Ready = true
        } finally {
            db.endTransaction()
        }
    }

    fun saveState(key: String, jsonPayload: String) {
        synchronized(dbLock) {
            val db = ensureOpen()
            db.execSQL(
                """
                INSERT INTO kv_store (k, v, updated_at)
                VALUES (?, ?, ?)
                ON CONFLICT(k) DO UPDATE SET
                    v = excluded.v,
                    updated_at = excluded.updated_at
                """.trimIndent(),
                arrayOf<Any>(key, jsonPayload, System.currentTimeMillis())
            )
        }
    }

    fun loadState(key: String): String? {
        synchronized(dbLock) {
            val db = ensureOpen()
            db.rawQuery(
                "SELECT v FROM kv_store WHERE k = ? LIMIT 1",
                arrayOf(key)
            ).use { cursor ->
                return if (cursor.moveToFirst()) cursor.getString(0) else null
            }
        }
    }

    fun deleteState(key: String) {
        synchronized(dbLock) {
            val db = ensureOpen()
            db.execSQL("DELETE FROM kv_store WHERE k = ?", arrayOf<Any>(key))
        }
    }

    fun upsertSearchIndex(
        bookId: String,
        chapterId: String,
        sceneNodeId: String,
        chapterTitle: String,
        prose: String
    ) {
        synchronized(dbLock) {
            val db = ensureOpen()
            db.beginTransaction()
            try {
                db.execSQL(
                    "DELETE FROM fts_scenes WHERE book_id = ? AND chapter_id = ? AND scene_node_id = ?",
                    arrayOf<Any>(bookId, chapterId, sceneNodeId)
                )
                db.execSQL(
                    """
                    INSERT INTO fts_scenes (book_id, chapter_id, scene_node_id, chapter_title, prose)
                    VALUES (?, ?, ?, ?, ?)
                    """.trimIndent(),
                    arrayOf<Any>(bookId, chapterId, sceneNodeId, chapterTitle, prose)
                )
                db.setTransactionSuccessful()
            } finally {
                db.endTransaction()
            }
        }
    }

    /**
     * Two-stage encrypted search:
     * 1. FTS5 MATCH + bm25() ranking + snippet() extraction (fast inverted index).
     * 2. Seamless encrypted LIKE fallback/supplement for arbitrary Chinese substrings,
     *    single CJK characters, or punctuation/symbol queries.
     */
    fun searchFts(bookId: String, query: String, limit: Int): List<VaultSearchHit> {
        val trimmed = query.trim()
        if (trimmed.isEmpty()) {
            return emptyList()
        }
        val safeLimit = limit.coerceIn(1, 200)

        synchronized(dbLock) {
            val db = ensureOpen()
            val results = ArrayList<VaultSearchHit>(safeLimit.coerceAtMost(64))
            val seenKeys = HashSet<String>()

            // Stage 1: FTS5 MATCH query
            val ftsQuery = buildSafeFtsMatchQuery(trimmed)
            if (fts5Ready && ftsQuery.isNotEmpty()) {
                try {
                    val sql: String
                    val args: Array<String>
                    if (bookId.isNotBlank()) {
                        sql = """
                            SELECT book_id, chapter_id, scene_node_id,
                                   snippet(fts_scenes, 4, '【', '】', '…', 24) AS snip,
                                   chapter_title, prose
                            FROM fts_scenes
                            WHERE book_id = ? AND fts_scenes MATCH ?
                            ORDER BY bm25(fts_scenes)
                            LIMIT ?
                        """.trimIndent()
                        args = arrayOf(bookId, ftsQuery, safeLimit.toString())
                    } else {
                        sql = """
                            SELECT book_id, chapter_id, scene_node_id,
                                   snippet(fts_scenes, 4, '【', '】', '…', 24) AS snip,
                                   chapter_title, prose
                            FROM fts_scenes
                            WHERE fts_scenes MATCH ?
                            ORDER BY bm25(fts_scenes)
                            LIMIT ?
                        """.trimIndent()
                        args = arrayOf(ftsQuery, safeLimit.toString())
                    }

                    db.rawQuery(sql, args).use { cursor ->
                        while (cursor.moveToNext() && results.size < safeLimit) {
                            val bId = cursor.getString(0) ?: ""
                            val cId = cursor.getString(1) ?: ""
                            val sId = cursor.getString(2) ?: ""
                            val rawSnip = cursor.getString(3) ?: ""
                            val title = cursor.getString(4) ?: ""
                            val prose = cursor.getString(5) ?: ""
                            val dedupKey = "$bId|$cId|$sId"
                            if (seenKeys.add(dedupKey)) {
                                val finalSnippet = if (rawSnip.contains('【')) {
                                    rawSnip.replace(WHITESPACE_REGEX, " ").trim()
                                } else {
                                    buildContextualSnippet(title, prose, trimmed)
                                }
                                results.add(VaultSearchHit(bId, cId, sId, finalSnippet))
                            }
                        }
                    }
                } catch (e: Exception) {
                    Log.d(TAG, "FTS5 MATCH fell back to encrypted LIKE scan for query='$trimmed'", e)
                }
            }

            // Stage 2: Encrypted LIKE fallback/supplement (guarantees 100% CJK substring hit rate)
            if (results.size < safeLimit) {
                val escaped = trimmed
                    .replace("\\", "\\\\")
                    .replace("%", "\\%")
                    .replace("_", "\\_")
                val likePattern = "%$escaped%"
                val fetchLimit = (safeLimit + seenKeys.size).coerceAtMost(250)

                val likeSql: String
                val likeArgs: Array<String>
                if (bookId.isNotBlank()) {
                    likeSql = """
                        SELECT book_id, chapter_id, scene_node_id, chapter_title, prose
                        FROM fts_scenes
                        WHERE book_id = ?
                          AND (prose LIKE ? ESCAPE '\' OR chapter_title LIKE ? ESCAPE '\')
                        LIMIT ?
                    """.trimIndent()
                    likeArgs = arrayOf(bookId, likePattern, likePattern, fetchLimit.toString())
                } else {
                    likeSql = """
                        SELECT book_id, chapter_id, scene_node_id, chapter_title, prose
                        FROM fts_scenes
                        WHERE prose LIKE ? ESCAPE '\' OR chapter_title LIKE ? ESCAPE '\'
                        LIMIT ?
                    """.trimIndent()
                    likeArgs = arrayOf(likePattern, likePattern, fetchLimit.toString())
                }

                db.rawQuery(likeSql, likeArgs).use { cursor ->
                    while (cursor.moveToNext() && results.size < safeLimit) {
                        val bId = cursor.getString(0) ?: ""
                        val cId = cursor.getString(1) ?: ""
                        val sId = cursor.getString(2) ?: ""
                        val title = cursor.getString(3) ?: ""
                        val prose = cursor.getString(4) ?: ""
                        val dedupKey = "$bId|$cId|$sId"
                        if (seenKeys.add(dedupKey)) {
                            val snippet = buildContextualSnippet(title, prose, trimmed)
                            results.add(VaultSearchHit(bId, cId, sId, snippet))
                        }
                    }
                }
            }

            return results
        }
    }

    fun queryCipherVersion(): String {
        synchronized(dbLock) {
            return try {
                val db = ensureOpen()
                db.rawQuery("PRAGMA cipher_version;", null).use { cursor ->
                    if (cursor.moveToFirst()) {
                        cursor.getString(0)?.takeIf { it.isNotBlank() } ?: "unknown"
                    } else {
                        "unknown"
                    }
                }
            } catch (e: Exception) {
                Log.e(TAG, "Failed to query PRAGMA cipher_version", e)
                "error: ${e.message}"
            }
        }
    }

    fun isFts5Available(): Boolean {
        synchronized(dbLock) {
            return try {
                val db = ensureOpen()
                var compileFlag = false
                db.rawQuery("PRAGMA compile_options;", null).use { cursor ->
                    while (cursor.moveToNext()) {
                        val opt = cursor.getString(0) ?: ""
                        if (opt.equals("ENABLE_FTS5", ignoreCase = true)) {
                            compileFlag = true
                            break
                        }
                    }
                }
                if (compileFlag && fts5Ready) {
                    return true
                }
                // Fallback direct table probe
                db.rawQuery("SELECT count(*) FROM fts_scenes", null).use { cursor ->
                    cursor.moveToFirst()
                }
                true
            } catch (e: Exception) {
                Log.w(TAG, "FTS5 availability probe failed", e)
                false
            }
        }
    }

    fun close() {
        synchronized(dbLock) {
            try {
                database?.close()
            } catch (e: Exception) {
                Log.w(TAG, "Error closing SQLCipher database", e)
            } finally {
                database = null
            }
        }
    }

    private fun buildSafeFtsMatchQuery(rawQuery: String): String {
        val tokens = rawQuery.split(WHITESPACE_REGEX).filter { it.isNotBlank() }
        if (tokens.isEmpty()) return ""

        return tokens.mapNotNull { token ->
            val cleaned = token.replace("\"", "").trim()
            if (cleaned.isEmpty()) {
                null
            } else if (ASCII_WORD_REGEX.matches(cleaned) && cleaned.length >= 2) {
                "\"$cleaned\"*"
            } else {
                "\"$cleaned\""
            }
        }.joinToString(" ")
    }

    private fun buildContextualSnippet(title: String, prose: String, query: String): String {
        val normalizedProse = prose.replace(WHITESPACE_REGEX, " ").trim()
        val normalizedTitle = title.replace(WHITESPACE_REGEX, " ").trim()

        val proseIdx = normalizedProse.indexOf(query, ignoreCase = true)
        if (proseIdx >= 0) {
            val start = (proseIdx - 28).coerceAtLeast(0)
            val matchEnd = (proseIdx + query.length).coerceAtMost(normalizedProse.length)
            val end = (matchEnd + 48).coerceAtMost(normalizedProse.length)
            val prefix = if (start > 0) "…" else ""
            val suffix = if (end < normalizedProse.length) "…" else ""
            val before = normalizedProse.substring(start, proseIdx)
            val matched = normalizedProse.substring(proseIdx, matchEnd)
            val after = normalizedProse.substring(matchEnd, end)
            return "$prefix$before【$matched】$after$suffix"
        }

        val titleIdx = normalizedTitle.indexOf(query, ignoreCase = true)
        if (titleIdx >= 0) {
            val matchEnd = (titleIdx + query.length).coerceAtMost(normalizedTitle.length)
            val highlightedTitle = normalizedTitle.substring(0, titleIdx) +
                "【" + normalizedTitle.substring(titleIdx, matchEnd) + "】" +
                normalizedTitle.substring(matchEnd)
            val preview = normalizedProse.take(44)
            return if (preview.isNotEmpty()) "$highlightedTitle · $preview" else highlightedTitle
        }

        val fallback = normalizedProse.take(72)
        return if (fallback.isNotEmpty()) fallback else normalizedTitle.take(72)
    }

    companion object {
        private const val TAG = "NovelBoxVaultDB"
        private const val DATABASE_NAME = "novelbox_vault_v1.db"
        private val nativeLibLoaded = AtomicBoolean(false)
        private val WHITESPACE_REGEX = Regex("\\s+")
        private val ASCII_WORD_REGEX = Regex("^[A-Za-z0-9_]+$")

        private fun ensureNativeLibraryLoaded() {
            if (nativeLibLoaded.compareAndSet(false, true)) {
                try {
                    System.loadLibrary("sqlcipher")
                } catch (t: Throwable) {
                    nativeLibLoaded.set(false)
                    throw t
                }
            }
        }
    }
}
