package io.novelbox.android

import android.content.ClipData
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.util.Log
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.fragment.app.FragmentActivity
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.CharBuffer
import java.nio.charset.Charset
import java.nio.charset.CodingErrorAction
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

@CapacitorPlugin(name = "NovelBoxNative")
class NovelBoxNativePlugin : Plugin() {

    private lateinit var secretManager: KeystoreSecretManager
    private lateinit var vaultDb: VaultDatabaseHelper
    private lateinit var baseHttpClient: OkHttpClient

    private val vaultExecutor: ExecutorService = Executors.newSingleThreadExecutor { runnable ->
        Thread(runnable, "NovelBox-VaultIO").apply { isDaemon = true }
    }
    private val fileExecutor: ExecutorService = Executors.newSingleThreadExecutor { runnable ->
        Thread(runnable, "NovelBox-FileExport").apply { isDaemon = true }
    }

    private val activeHttpCalls = ConcurrentHashMap<String, Call>()
    private val abortedRequests = ConcurrentHashMap.newKeySet<String>()

    override fun load() {
        super.load()
        secretManager = KeystoreSecretManager(context.applicationContext)
        vaultDb = VaultDatabaseHelper(context.applicationContext, secretManager)
        baseHttpClient = OkHttpClient.Builder()
            .connectTimeout(30, TimeUnit.SECONDS)
            .readTimeout(120, TimeUnit.SECONDS)
            .writeTimeout(30, TimeUnit.SECONDS)
            .callTimeout(0, TimeUnit.MILLISECONDS)
            .retryOnConnectionFailure(true)
            .build()
    }

    override fun handleOnDestroy() {
        super.handleOnDestroy()
        for ((requestId, httpCall) in activeHttpCalls) {
            abortedRequests.add(requestId)
            try {
                httpCall.cancel()
            } catch (_: Exception) {
            }
        }
        activeHttpCalls.clear()
        abortedRequests.clear()
        vaultExecutor.shutdown()
        fileExecutor.shutdown()
        if (::vaultDb.isInitialized) {
            vaultDb.close()
        }
    }

    // -------------------------------------------------------------------------
    // 1. CORS-Free OkHttp 4 SSE Streaming Engine
    // -------------------------------------------------------------------------

    @PluginMethod
    fun startHttpStream(call: PluginCall) {
        val requestId = call.getString("requestId")?.trim()
        val url = call.getString("url")?.trim()
        if (requestId.isNullOrEmpty() || url.isNullOrEmpty()) {
            call.reject("Missing required parameters: requestId and url")
            return
        }

        val method = (call.getString("method") ?: "POST").uppercase()
        val headersObj = call.getObject("headers") ?: JSObject()
        val bodyStr = call.getString("body") ?: ""
        val timeoutMs = (call.getInt("timeoutMs") ?: 120_000).coerceAtLeast(5_000).toLong()

        try {
            val requestBuilder = Request.Builder().url(url)
            var contentTypeHeader: String? = null

            val keysIter = headersObj.keys()
            while (keysIter.hasNext()) {
                val key = keysIter.next()
                val value = headersObj.getString(key)
                if (value != null) {
                    if (key.equals("Content-Type", ignoreCase = true)) {
                        contentTypeHeader = value
                    }
                    requestBuilder.header(key, value)
                }
            }

            if (method == "GET" || method == "HEAD") {
                requestBuilder.method(method, null)
            } else {
                val mediaType = (contentTypeHeader ?: "application/json; charset=utf-8").toMediaTypeOrNull()
                requestBuilder.method(method, bodyStr.toRequestBody(mediaType))
            }

            val request = requestBuilder.build()
            val perCallClient = baseHttpClient.newBuilder()
                .readTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                .callTimeout(0, TimeUnit.MILLISECONDS)
                .build()

            // Cancel any previous in-flight request with the same requestId
            activeHttpCalls.remove(requestId)?.cancel()
            abortedRequests.remove(requestId)

            val httpCall = perCallClient.newCall(request)
            activeHttpCalls[requestId] = httpCall

            httpCall.enqueue(object : Callback {
                override fun onFailure(call: Call, e: IOException) {
                    activeHttpCalls.remove(requestId, call)
                    if (call.isCanceled() || abortedRequests.remove(requestId)) {
                        return
                    }
                    val ev = JSObject()
                        .put("requestId", requestId)
                        .put("error", e.message ?: e.javaClass.simpleName)
                        .put("done", true)
                    notifyListeners(EVENT_HTTP_STREAM_CHUNK, ev)
                }

                override fun onResponse(call: Call, response: Response) {
                    try {
                        response.use { resp ->
                            val statusCode = resp.code
                            val responseBody = resp.body

                            if (!resp.isSuccessful) {
                                val errSnippet = try {
                                    responseBody?.string()?.take(400) ?: ""
                                } catch (_: Exception) {
                                    ""
                                }
                                if (!call.isCanceled() && !abortedRequests.contains(requestId)) {
                                    val ev = JSObject()
                                        .put("requestId", requestId)
                                        .put("statusCode", statusCode)
                                        .put("error", "HTTP $statusCode: $errSnippet")
                                        .put("done", true)
                                    notifyListeners(EVENT_HTTP_STREAM_CHUNK, ev)
                                }
                                return
                            }

                            if (responseBody == null) {
                                if (!call.isCanceled() && !abortedRequests.contains(requestId)) {
                                    notifyListeners(
                                        EVENT_HTTP_STREAM_CHUNK,
                                        JSObject()
                                            .put("requestId", requestId)
                                            .put("statusCode", statusCode)
                                            .put("done", true)
                                    )
                                }
                                return
                            }

                            streamUtf8Body(
                                requestId = requestId,
                                statusCode = statusCode,
                                httpCall = call,
                                inputStream = responseBody.byteStream()
                            )
                        }
                    } catch (e: IOException) {
                        if (!call.isCanceled() && !abortedRequests.contains(requestId)) {
                            val ev = JSObject()
                                .put("requestId", requestId)
                                .put("error", e.message ?: "Stream interrupted")
                                .put("done", true)
                            notifyListeners(EVENT_HTTP_STREAM_CHUNK, ev)
                        }
                    } catch (e: Exception) {
                        Log.e(TAG, "Unexpected error while streaming HTTP response", e)
                        if (!call.isCanceled() && !abortedRequests.contains(requestId)) {
                            val ev = JSObject()
                                .put("requestId", requestId)
                                .put("error", e.message ?: e.javaClass.simpleName)
                                .put("done", true)
                            notifyListeners(EVENT_HTTP_STREAM_CHUNK, ev)
                        }
                    } finally {
                        activeHttpCalls.remove(requestId, call)
                        abortedRequests.remove(requestId)
                    }
                }
            })

            call.resolve(JSObject().put("started", true))
        } catch (e: Exception) {
            activeHttpCalls.remove(requestId)
            call.reject("Failed to start HTTP stream: ${e.message}", e)
        }
    }

    /**
     * Unbuffered chunk-by-chunk UTF-8 stream reader using CharsetDecoder so multi-byte
     * Chinese characters split across TCP packets are decoded cleanly without waiting
     * for an internal buffer to fill.
     */
    private fun streamUtf8Body(
        requestId: String,
        statusCode: Int,
        httpCall: Call,
        inputStream: java.io.InputStream
    ) {
        val decoder = Charsets.UTF_8.newDecoder()
            .onMalformedInput(CodingErrorAction.REPLACE)
            .onUnmappableCharacter(CodingErrorAction.REPLACE)

        val rawBuf = ByteArray(4096)
        val inBuf = ByteBuffer.allocate(rawBuf.size + 16)
        val outBuf = CharBuffer.allocate(rawBuf.size + 16)

        while (true) {
            if (httpCall.isCanceled() || abortedRequests.contains(requestId)) {
                return
            }
            val bytesRead = inputStream.read(rawBuf)
            if (bytesRead == -1) {
                break
            }
            if (bytesRead == 0) {
                continue
            }

            inBuf.put(rawBuf, 0, bytesRead)
            inBuf.flip()

            val chunkBuilder = StringBuilder(bytesRead)
            while (true) {
                val result = decoder.decode(inBuf, outBuf, false)
                outBuf.flip()
                if (outBuf.hasRemaining()) {
                    chunkBuilder.append(outBuf)
                }
                outBuf.clear()
                if (result.isUnderflow) {
                    break
                }
            }
            inBuf.compact()

            if (chunkBuilder.isNotEmpty() && !httpCall.isCanceled() && !abortedRequests.contains(requestId)) {
                val chunkEvent = JSObject()
                    .put("requestId", requestId)
                    .put("statusCode", statusCode)
                    .put("chunk", chunkBuilder.toString())
                notifyListeners(EVENT_HTTP_STREAM_CHUNK, chunkEvent)
            }
        }

        if (httpCall.isCanceled() || abortedRequests.contains(requestId)) {
            return
        }

        // Flush any trailing bytes in the UTF-8 decoder
        inBuf.flip()
        val tailBuilder = StringBuilder()
        while (true) {
            val result = decoder.decode(inBuf, outBuf, true)
            outBuf.flip()
            if (outBuf.hasRemaining()) {
                tailBuilder.append(outBuf)
            }
            outBuf.clear()
            if (result.isUnderflow) {
                break
            }
        }
        while (true) {
            val result = decoder.flush(outBuf)
            outBuf.flip()
            if (outBuf.hasRemaining()) {
                tailBuilder.append(outBuf)
            }
            outBuf.clear()
            if (result.isUnderflow) {
                break
            }
        }

        val doneEvent = JSObject()
            .put("requestId", requestId)
            .put("statusCode", statusCode)
            .put("done", true)
        if (tailBuilder.isNotEmpty()) {
            doneEvent.put("chunk", tailBuilder.toString())
        }
        notifyListeners(EVENT_HTTP_STREAM_CHUNK, doneEvent)
    }

    @PluginMethod
    fun abortHttpStream(call: PluginCall) {
        val requestId = call.getString("requestId")?.trim()
        if (requestId.isNullOrEmpty()) {
            call.resolve(JSObject().put("aborted", false))
            return
        }

        abortedRequests.add(requestId)
        val existing = activeHttpCalls.remove(requestId)
        if (existing != null) {
            existing.cancel()
            call.resolve(JSObject().put("aborted", true))
        } else {
            call.resolve(JSObject().put("aborted", false))
        }
    }

    // -------------------------------------------------------------------------
    // 2. SQLCipher AES-256 + FTS5 Encrypted Vault
    // -------------------------------------------------------------------------

    @PluginMethod
    fun vaultSaveState(call: PluginCall) {
        val key = call.getString("key")?.trim()
        val jsonPayload = call.getString("jsonPayload")
        if (key.isNullOrEmpty() || jsonPayload == null) {
            call.reject("Missing required parameters: key and jsonPayload")
            return
        }

        vaultExecutor.execute {
            try {
                vaultDb.saveState(key, jsonPayload)
                call.resolve(
                    JSObject()
                        .put("ok", true)
                        .put("encrypted", true)
                )
            } catch (e: Exception) {
                Log.e(TAG, "vaultSaveState failed for key=$key", e)
                call.reject("Failed to save encrypted vault state: ${e.message}", e)
            }
        }
    }

    @PluginMethod
    fun vaultLoadState(call: PluginCall) {
        val key = call.getString("key")?.trim()
        if (key.isNullOrEmpty()) {
            call.reject("Missing required parameter: key")
            return
        }

        vaultExecutor.execute {
            try {
                val payload = vaultDb.loadState(key)
                val result = JSObject()
                    .put("jsonPayload", payload ?: JSONObject.NULL)
                    .put("encrypted", true)
                call.resolve(result)
            } catch (e: Exception) {
                Log.e(TAG, "vaultLoadState failed for key=$key", e)
                call.reject("Failed to load encrypted vault state: ${e.message}", e)
            }
        }
    }

    @PluginMethod
    fun vaultUpsertSearchIndex(call: PluginCall) {
        val bookId = call.getString("bookId") ?: ""
        val chapterId = call.getString("chapterId") ?: ""
        val sceneNodeId = call.getString("sceneNodeId") ?: ""
        val chapterTitle = call.getString("chapterTitle") ?: ""
        val prose = call.getString("prose") ?: ""

        if (bookId.isBlank() || chapterId.isBlank()) {
            call.reject("Missing required parameters: bookId and chapterId")
            return
        }

        vaultExecutor.execute {
            try {
                vaultDb.upsertSearchIndex(bookId, chapterId, sceneNodeId, chapterTitle, prose)
                call.resolve(JSObject().put("ok", true))
            } catch (e: Exception) {
                Log.e(TAG, "vaultUpsertSearchIndex failed", e)
                call.reject("Failed to update FTS5 search index: ${e.message}", e)
            }
        }
    }

    @PluginMethod
    fun vaultSearchFts(call: PluginCall) {
        val bookId = call.getString("bookId") ?: ""
        val query = call.getString("query") ?: ""
        val limit = call.getInt("limit") ?: 30

        vaultExecutor.execute {
            try {
                val hits = vaultDb.searchFts(bookId, query, limit)
                val hitsArray = JSArray()
                for (hit in hits) {
                    hitsArray.put(
                        JSObject()
                            .put("bookId", hit.bookId)
                            .put("chapterId", hit.chapterId)
                            .put("sceneNodeId", hit.sceneNodeId)
                            .put("snippet", hit.snippet)
                    )
                }
                call.resolve(JSObject().put("hits", hitsArray))
            } catch (e: Exception) {
                Log.e(TAG, "vaultSearchFts failed", e)
                call.reject("Failed to search encrypted vault: ${e.message}", e)
            }
        }
    }

    // -------------------------------------------------------------------------
    // 3. Android Keystore Hardware-Encrypted API Key Storage
    // -------------------------------------------------------------------------

    @PluginMethod
    fun saveSecretKey(call: PluginCall) {
        val profileId = call.getString("profileId")?.trim()
        val apiKey = call.getString("apiKey")
        if (profileId.isNullOrEmpty() || apiKey == null) {
            call.reject("Missing required parameters: profileId and apiKey")
            return
        }

        vaultExecutor.execute {
            try {
                if (secretManager.isKeystoreEncrypted) {
                    secretManager.saveApiKey(profileId, apiKey)
                } else {
                    // Graceful fallback into AES-256 SQLCipher vault on devices without healthy Keystore
                    vaultDb.saveState(VAULT_SECRET_PREFIX + profileId, apiKey)
                }
                call.resolve(JSObject().put("ok", true))
            } catch (e: Exception) {
                Log.w(TAG, "Primary secret save failed, falling back to SQLCipher vault", e)
                try {
                    vaultDb.saveState(VAULT_SECRET_PREFIX + profileId, apiKey)
                    call.resolve(JSObject().put("ok", true))
                } catch (vaultErr: Exception) {
                    call.reject("Failed to save secret key: ${vaultErr.message}", vaultErr)
                }
            }
        }
    }

    @PluginMethod
    fun getSecretKey(call: PluginCall) {
        val profileId = call.getString("profileId")?.trim()
        if (profileId.isNullOrEmpty()) {
            call.reject("Missing required parameter: profileId")
            return
        }

        vaultExecutor.execute {
            try {
                var apiKey: String? = null
                if (secretManager.isKeystoreEncrypted) {
                    apiKey = try {
                        secretManager.getApiKey(profileId)
                    } catch (e: Exception) {
                        Log.w(TAG, "Keystore read failed, checking SQLCipher vault fallback", e)
                        null
                    }
                }
                if (apiKey == null) {
                    apiKey = vaultDb.loadState(VAULT_SECRET_PREFIX + profileId)
                }
                call.resolve(JSObject().put("apiKey", apiKey ?: JSONObject.NULL))
            } catch (e: Exception) {
                Log.e(TAG, "getSecretKey failed", e)
                call.reject("Failed to load secret key: ${e.message}", e)
            }
        }
    }

    @PluginMethod
    fun deleteSecretKey(call: PluginCall) {
        val profileId = call.getString("profileId")?.trim()
        if (profileId.isNullOrEmpty()) {
            call.reject("Missing required parameter: profileId")
            return
        }

        vaultExecutor.execute {
            try {
                try {
                    secretManager.deleteApiKey(profileId)
                } catch (e: Exception) {
                    Log.w(TAG, "Keystore delete skipped", e)
                }
                try {
                    vaultDb.deleteState(VAULT_SECRET_PREFIX + profileId)
                } catch (e: Exception) {
                    Log.w(TAG, "Vault fallback secret delete skipped", e)
                }
                call.resolve(JSObject().put("ok", true))
            } catch (e: Exception) {
                call.reject("Failed to delete secret key: ${e.message}", e)
            }
        }
    }

    // -------------------------------------------------------------------------
    // 4. Native JVM GB18030 / UTF-8 / Binary EPUB File Export + System Share
    // -------------------------------------------------------------------------

    @PluginMethod
    fun exportNovelFile(call: PluginCall) {
        val rawFileName = call.getString("fileName") ?: "novel_export.txt"
        val mimeType = call.getString("mimeType")?.ifBlank { "text/plain" } ?: "text/plain"
        val encoding = (call.getString("encoding") ?: "utf-8").lowercase()
        val content = call.getString("content")
        val shareAfterSave = call.getBoolean("shareAfterSave", false) ?: false

        if (content == null) {
            call.reject("Missing required parameter: content")
            return
        }

        fileExecutor.execute {
            try {
                val safeFileName = sanitizeFileName(rawFileName)
                val bytes = encodeExportContent(content, encoding)
                val savedPath = saveToDownloadsOrDocuments(safeFileName, mimeType, bytes)

                var shared = false
                if (shareAfterSave) {
                    shared = shareExportedBytes(safeFileName, mimeType, bytes)
                }

                call.resolve(
                    JSObject()
                        .put("savedPath", savedPath)
                        .put("byteLength", bytes.size)
                        .put("shared", shared)
                )
            } catch (e: Exception) {
                Log.e(TAG, "exportNovelFile failed", e)
                call.reject("Failed to export file: ${e.message}", e)
            }
        }
    }

    private fun sanitizeFileName(raw: String): String {
        val cleaned = raw
            .replace(Regex("[\\\\/:*?\"<>|\\r\\n\\t]"), "_")
            .replace("..", "_")
            .trim()
            .trim('.')
        return cleaned.ifEmpty { "novel_export.txt" }
    }

    private fun encodeExportContent(content: String, encoding: String): ByteArray {
        return when (encoding) {
            "utf-8" -> content.toByteArray(Charsets.UTF_8)
            "utf-8-bom" -> {
                val bom = byteArrayOf(0xEF.toByte(), 0xBB.toByte(), 0xBF.toByte())
                val textBytes = content.toByteArray(Charsets.UTF_8)
                bom + textBytes
            }
            "gb18030" -> content.toByteArray(Charset.forName("GB18030"))
            "base64" -> Base64.decode(content, Base64.DEFAULT)
            else -> content.toByteArray(Charsets.UTF_8)
        }
    }

    private fun saveToDownloadsOrDocuments(
        fileName: String,
        mimeType: String,
        bytes: ByteArray
    ): String {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val resolver = context.contentResolver
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, fileName)
                put(MediaStore.Downloads.MIME_TYPE, mimeType)
                put(
                    MediaStore.Downloads.RELATIVE_PATH,
                    "${Environment.DIRECTORY_DOWNLOADS}/NovelBox"
                )
                put(MediaStore.Downloads.IS_PENDING, 1)
            }

            val collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI
            val uri = resolver.insert(collection, values)
            if (uri != null) {
                try {
                    resolver.openOutputStream(uri, "w")?.use { out ->
                        out.write(bytes)
                        out.flush()
                    } ?: throw IOException("Unable to open MediaStore output stream")

                    val completeValues = ContentValues().apply {
                        put(MediaStore.Downloads.IS_PENDING, 0)
                    }
                    resolver.update(uri, completeValues, null, null)

                    var finalName = fileName
                    resolver.query(
                        uri,
                        arrayOf(MediaStore.Downloads.DISPLAY_NAME),
                        null,
                        null,
                        null
                    )?.use { cursor ->
                        if (cursor.moveToFirst()) {
                            cursor.getString(0)?.takeIf { it.isNotBlank() }?.let { finalName = it }
                        }
                    }
                    return "Download/NovelBox/$finalName"
                } catch (e: Exception) {
                    try {
                        resolver.delete(uri, null, null)
                    } catch (_: Exception) {
                    }
                    Log.w(TAG, "MediaStore save failed, falling back to app Documents dir", e)
                }
            }
        }

        val baseDir = context.getExternalFilesDir(Environment.DIRECTORY_DOCUMENTS)
            ?: context.filesDir
        val outDir = File(baseDir, "NovelBox").apply {
            if (!exists()) mkdirs()
        }
        val outFile = File(outDir, fileName)
        outFile.writeBytes(bytes)
        return outFile.absolutePath
    }

    private fun shareExportedBytes(fileName: String, mimeType: String, bytes: ByteArray): Boolean {
        return try {
            val exportCacheDir = File(context.cacheDir, "exports").apply {
                if (!exists()) mkdirs()
            }
            val shareFile = File(exportCacheDir, fileName)
            shareFile.writeBytes(bytes)

            val authority = "${context.packageName}.fileprovider"
            val contentUri = FileProvider.getUriForFile(context, authority, shareFile)

            val sendIntent = Intent(Intent.ACTION_SEND).apply {
                type = mimeType.ifBlank { "*/*" }
                putExtra(Intent.EXTRA_STREAM, contentUri)
                putExtra(Intent.EXTRA_TITLE, fileName)
                clipData = ClipData.newUri(context.contentResolver, fileName, contentUri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }

            val chooser = Intent.createChooser(sendIntent, fileName).apply {
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }

            val hostActivity = activity
            if (hostActivity != null && !hostActivity.isFinishing) {
                hostActivity.runOnUiThread {
                    try {
                        hostActivity.startActivity(chooser)
                    } catch (e: Exception) {
                        Log.w(TAG, "Unable to open Android share sheet", e)
                    }
                }
                true
            } else {
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                context.startActivity(chooser)
                true
            }
        } catch (e: Exception) {
            Log.w(TAG, "Share sheet launch failed for $fileName", e)
            false
        }
    }

    // -------------------------------------------------------------------------
    // 5. Device & Encrypted Vault Runtime Info
    // -------------------------------------------------------------------------

    @PluginMethod
    fun getRuntimeInfo(call: PluginCall) {
        vaultExecutor.execute {
            try {
                val cipherVersion = vaultDb.queryCipherVersion()
                val fts5Enabled = vaultDb.isFts5Available()
                val appVersion = resolveAppVersionName()

                call.resolve(
                    JSObject()
                        .put("platform", "android")
                        .put("sqlcipherVersion", cipherVersion)
                        .put("fts5Enabled", fts5Enabled)
                        .put("keystoreEncrypted", secretManager.isKeystoreEncrypted)
                        .put("appVersion", appVersion)
                )
            } catch (e: Exception) {
                Log.e(TAG, "getRuntimeInfo failed", e)
                call.reject("Failed to query runtime info: ${e.message}", e)
            }
        }
    }

    private fun resolveAppVersionName(): String {
        return try {
            val pm = context.packageManager
            val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getPackageInfo(context.packageName, PackageManager.PackageInfoFlags.of(0))
            } else {
                @Suppress("DEPRECATION")
                pm.getPackageInfo(context.packageName, 0)
            }
            info.versionName?.takeIf { it.isNotBlank() } ?: "1.0.0"
        } catch (_: Exception) {
            "1.0.0"
        }
    }

    // -------------------------------------------------------------------------
    // 6. Android Biometric / Device PIN Privacy Lock Helpers
    // -------------------------------------------------------------------------

    @PluginMethod
    fun checkBiometricAvailable(call: PluginCall) {
        val authenticators = supportedPrivacyAuthenticators()
        val status = BiometricManager.from(context).canAuthenticate(authenticators)
        val available = status == BiometricManager.BIOMETRIC_SUCCESS
        call.resolve(
            JSObject()
                .put("available", available)
                .put("statusCode", status)
        )
    }

    @PluginMethod
    fun authenticatePrivacyLock(call: PluginCall) {
        val hostActivity = activity as? FragmentActivity
        if (hostActivity == null || hostActivity.isFinishing) {
            call.reject("Activity unavailable for biometric authentication")
            return
        }

        val title = call.getString("title") ?: "NovelBox 隐私保险库"
        val subtitle = call.getString("subtitle") ?: "请验证生物识别或设备锁屏密码以解锁本地文稿"
        val cancelText = call.getString("cancelText") ?: "取消"

        val authenticators = supportedPrivacyAuthenticators()
        val canAuth = BiometricManager.from(context).canAuthenticate(authenticators)
        if (canAuth != BiometricManager.BIOMETRIC_SUCCESS) {
            call.resolve(
                JSObject()
                    .put("authenticated", false)
                    .put("error", "Biometric or device credential unavailable (code=$canAuth)")
            )
            return
        }

        hostActivity.runOnUiThread {
            try {
                val executor = ContextCompat.getMainExecutor(hostActivity)
                val prompt = BiometricPrompt(
                    hostActivity,
                    executor,
                    object : BiometricPrompt.AuthenticationCallback() {
                        override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                            call.resolve(JSObject().put("authenticated", true))
                        }

                        override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                            call.resolve(
                                JSObject()
                                    .put("authenticated", false)
                                    .put("error", errString.toString())
                            )
                        }

                        override fun onAuthenticationFailed() {
                            // Allow user to retry inside the system biometric dialog
                        }
                    }
                )

                val infoBuilder = BiometricPrompt.PromptInfo.Builder()
                    .setTitle(title)
                    .setSubtitle(subtitle)
                    .setAllowedAuthenticators(authenticators)

                if ((authenticators and BiometricManager.Authenticators.DEVICE_CREDENTIAL) == 0) {
                    infoBuilder.setNegativeButtonText(cancelText)
                }

                prompt.authenticate(infoBuilder.build())
            } catch (e: Exception) {
                call.reject("Failed to launch biometric prompt: ${e.message}", e)
            }
        }
    }

    private fun supportedPrivacyAuthenticators(): Int {
        return when {
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.R ->
                BiometricManager.Authenticators.BIOMETRIC_STRONG or
                    BiometricManager.Authenticators.BIOMETRIC_WEAK or
                    BiometricManager.Authenticators.DEVICE_CREDENTIAL
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ->
                BiometricManager.Authenticators.BIOMETRIC_WEAK or
                    BiometricManager.Authenticators.DEVICE_CREDENTIAL
            else ->
                BiometricManager.Authenticators.BIOMETRIC_WEAK
        }
    }

    companion object {
        private const val TAG = "NovelBoxNative"
        private const val EVENT_HTTP_STREAM_CHUNK = "httpStreamChunk"
        private const val VAULT_SECRET_PREFIX = "__keystore_fallback_secret__:"
    }
}
