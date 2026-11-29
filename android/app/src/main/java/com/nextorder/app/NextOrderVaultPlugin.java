package com.nextorder.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Small, Android-only credential vault. SharedPreferences contains authenticated
 * ciphertext; the encryption key stays in Android Keystore. No plaintext fallback.
 * This protects saved data at rest, not credentials used by a compromised app.
 */
@CapacitorPlugin(name = "NextOrderVault")
public class NextOrderVaultPlugin extends Plugin {
    private static final String KEY_ALIAS = "com.nextorder.app.vault.v1";
    private static final String PREFERENCES = "nextorder_secure_vault_v1";
    private static final Object KEY_LOCK = new Object();
    private static final int MAX_VALUE_BYTES = 64 * 1024;

    private SharedPreferences preferences() {
        return getContext().getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE);
    }

    private String keyFrom(PluginCall call) {
        String key = call.getString("key");
        if (key == null || !key.matches("[a-zA-Z0-9_.:-]{1,160}")) {
            call.reject("A valid vault key is required.", "INVALID_KEY");
            return null;
        }
        return key;
    }

    private SecretKey encryptionKey() throws Exception {
        synchronized (KEY_LOCK) {
            KeyStore store = KeyStore.getInstance("AndroidKeyStore");
            store.load(null);
            if (store.containsAlias(KEY_ALIAS)) {
                return (SecretKey) store.getKey(KEY_ALIAS, null);
            }
            KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder(
                    KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                    .setKeySize(256)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setRandomizedEncryptionRequired(true)
                    .build());
            return generator.generateKey();
        }
    }

    private byte[] additionalData(String key) {
        return (PREFERENCES + ":" + key).getBytes(StandardCharsets.UTF_8);
    }

    @PluginMethod
    public void get(PluginCall call) {
        String key = keyFrom(call);
        if (key == null) return;
        try {
            String envelope = preferences().getString(key, null);
            JSObject result = new JSObject();
            if (envelope == null) {
                result.put("value", JSONObject.NULL);
            } else {
                String[] parts = envelope.split("\\.", -1);
                if (parts.length != 3 || !"v1".equals(parts[0])) {
                    call.reject("Saved credentials cannot be read. Reconnect this store.", "VAULT_UNREADABLE");
                    return;
                }
                byte[] iv = Base64.decode(parts[1], Base64.NO_WRAP);
                byte[] ciphertext = Base64.decode(parts[2], Base64.NO_WRAP);
                if (iv.length != 12 || ciphertext.length < 16 || ciphertext.length > MAX_VALUE_BYTES + 16) {
                    call.reject("Saved credentials cannot be read. Reconnect this store.", "VAULT_UNREADABLE");
                    return;
                }
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.DECRYPT_MODE, encryptionKey(), new GCMParameterSpec(128, iv));
                cipher.updateAAD(additionalData(key));
                result.put("value", new String(cipher.doFinal(ciphertext), StandardCharsets.UTF_8));
            }
            call.resolve(result);
        } catch (Exception ignored) {
            // Never include ciphertext, store credentials or raw crypto errors in logs.
            call.reject("Saved credentials cannot be read. Reconnect this store.", "VAULT_UNREADABLE");
        }
    }

    @PluginMethod
    public void set(PluginCall call) {
        String key = keyFrom(call);
        if (key == null) return;
        String value = call.getString("value");
        if (value == null || value.getBytes(StandardCharsets.UTF_8).length > MAX_VALUE_BYTES) {
            call.reject("A vault value of at most 64 KiB is required.", "INVALID_VALUE");
            return;
        }
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, encryptionKey());
            cipher.updateAAD(additionalData(key));
            byte[] ciphertext = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
            String envelope = "v1." + Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP)
                    + "." + Base64.encodeToString(ciphertext, Base64.NO_WRAP);
            if (!preferences().edit().putString(key, envelope).commit()) {
                call.reject("Credentials could not be saved securely. Try again.", "VAULT_WRITE_FAILED");
                return;
            }
            call.resolve();
        } catch (Exception ignored) {
            call.reject("Credentials could not be saved securely. Try again.", "VAULT_WRITE_FAILED");
        }
    }

    @PluginMethod
    public void remove(PluginCall call) {
        String key = keyFrom(call);
        if (key == null) return;
        try {
            if (!preferences().edit().remove(key).commit()) {
                call.reject("Saved credentials could not be removed. Try again.", "VAULT_REMOVE_FAILED");
                return;
            }
            call.resolve();
        } catch (Exception ignored) {
            call.reject("Saved credentials could not be removed. Try again.", "VAULT_REMOVE_FAILED");
        }
    }
}
