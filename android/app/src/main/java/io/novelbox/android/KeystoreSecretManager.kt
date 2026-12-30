package io.novelbox.android

import android.content.Context
import android.content.SharedPreferences
import android.os.Build
import android.util.Log
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import java.io.File
import java.security.SecureRandom

/**
 * Hardware-backed Android Keystore secret manager using Jetpack Security Crypto
 * (MasterKey AES256_GCM + EncryptedSharedPreferences AES256_SIV / AES256_GCM).
 *
 * Gracefully degrades without crashing on exotic/broken OEM Keystore implementations.
 */
class KeystoreSecretManager(context: Context) {

    private val appContext: Context = context.applicationContext
    private val secureRandom = SecureRandom()

    @Volatile
    var isKeystoreEncrypted: Boolean = false
        private set

    private val prefs: SharedPreferences = initPreferences()

    private fun initPreferences(): SharedPreferences {
        try {
            val encrypted = createEncryptedPrefs()
            isKeystoreEncrypted = true
            return encrypted
        } catch (firstError: Exception) {
            Log.w(TAG, "EncryptedSharedPreferences init failed, attempting clean recovery", firstError)
            clearCorruptedPrefsFile(ENCRYPTED_PREFS_NAME)
            try {
                val recovered = createEncryptedPrefs()
                isKeystoreEncrypted = true
                return recovered
            } catch (secondError: Exception) {
                Log.e(
                    TAG,
                    "Android Keystore unavailable on this device; degrading gracefully to fallback storage",
                    secondError
                )
                isKeystoreEncrypted = false
                return appContext.getSharedPreferences(FALLBACK_PREFS_NAME, Context.MODE_PRIVATE)
            }
        }
    }

    private fun createEncryptedPrefs(): SharedPreferences {
        val masterKey = MasterKey.Builder(appContext)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()

        return EncryptedSharedPreferences.create(
            appContext,
            ENCRYPTED_PREFS_NAME,
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        )
    }

    private fun clearCorruptedPrefsFile(prefsName: String) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                appContext.deleteSharedPreferences(prefsName)
            } else {
                val prefsDir = File(appContext.applicationInfo.dataDir, "shared_prefs")
                File(prefsDir, "$prefsName.xml").delete()
            }
        } catch (e: Exception) {
            Log.w(TAG, "Unable to delete corrupted prefs file $prefsName", e)
        }
    }

    /**
     * Returns a 256-bit (32 random bytes -> 64 hex chars) passphrase for SQLCipher AES-256.
     * Generated once using SecureRandom and persisted in Keystore-backed EncryptedSharedPreferences.
     */
    @Synchronized
    fun getOrCreateVaultPassphrase(): ByteArray {
        val existing = prefs.getString(VAULT_PASSPHRASE_KEY, null)
        if (!existing.isNullOrBlank()) {
            return existing.toByteArray(Charsets.UTF_8)
        }

        val rawBytes = ByteArray(32)
        secureRandom.nextBytes(rawBytes)
        val hexKey = buildString(64) {
            for (b in rawBytes) {
                val v = b.toInt() and 0xFF
                append(HEX_CHARS[v ushr 4])
                append(HEX_CHARS[v and 0x0F])
            }
        }
        rawBytes.fill(0)

        prefs.edit().putString(VAULT_PASSPHRASE_KEY, hexKey).commit()
        return hexKey.toByteArray(Charsets.UTF_8)
    }

    @Synchronized
    fun saveApiKey(profileId: String, apiKey: String) {
        prefs.edit().putString(API_KEY_PREFIX + profileId, apiKey).apply()
    }

    @Synchronized
    fun getApiKey(profileId: String): String? {
        return prefs.getString(API_KEY_PREFIX + profileId, null)
    }

    @Synchronized
    fun deleteApiKey(profileId: String) {
        prefs.edit().remove(API_KEY_PREFIX + profileId).apply()
    }

    companion object {
        private const val TAG = "NovelBoxKeystore"
        private const val ENCRYPTED_PREFS_NAME = "novelbox_keystore_secrets_v1"
        private const val FALLBACK_PREFS_NAME = "novelbox_fallback_secrets_v1"
        private const val VAULT_PASSPHRASE_KEY = "__novelbox_sqlcipher_key_v1__"
        private const val API_KEY_PREFIX = "byok_api_key_"
        private val HEX_CHARS = "0123456789abcdef".toCharArray()
    }
}
