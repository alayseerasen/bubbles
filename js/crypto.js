/* ============================================================
   BUBBLES — MESSAGE ENCRYPTION (js/crypto.js)
   ------------------------------------------------------------
   Новые сообщения используют AES-256-GCM с уникальным 96-битным IV
   и дополнительными аутентифицируемыми данными (AAD), привязывающими
   шифротекст к ID сообщения, участникам и полю (текст/изображение).
   Это защищает от незаметной подмены или перестановки шифротекстов.

   ВАЖНО О ГРАНИЦАХ ЗАЩИТЫ:
   Ключ переписки по-прежнему хранится в conversation_keys в Supabase,
   доступ к строке ограничен RLS. Поэтому владелец инфраструктуры
   Supabase/БД технически может получить ключ и расшифровать сообщения.
   Это шифрование на уровне приложения, но НЕ полноценное E2E.

   Старые сообщения с обычным Base64-IV продолжают расшифровываться.
   Новые IV имеют префикс "v2." и требуют корректного AAD.
   ============================================================ */

const BubblesCrypto = (() => {
    const conversationKeyCache = new Map();
    const encoder = new TextEncoder();
    let loggedDecryptNotice = false;

    function bufToBase64(buf) {
        const bytes = new Uint8Array(buf);
        let binary = "";
        for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
        return btoa(binary);
    }

    function base64ToBuf(b64) {
        if (typeof b64 !== "string" || !b64) throw new TypeError("Invalid base64 value");
        const binary = atob(b64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        return bytes.buffer;
    }

    function orderedPair(myId, partnerId) {
        return myId < partnerId ? [myId, partnerId] : [partnerId, myId];
    }

    function cacheKey(myId, partnerId) {
        return `${myId}:${partnerId}`;
    }

    function messageAad(context) {
        if (!context || !context.messageId || !context.senderId || !context.receiverId || !context.field) {
            throw new Error("Missing message authentication context");
        }
        return encoder.encode(JSON.stringify({
            domain: "bubbles-message",
            version: 2,
            messageId: String(context.messageId),
            senderId: String(context.senderId),
            receiverId: String(context.receiverId),
            field: String(context.field)
        }));
    }

    async function importKeyFromBase64(b64) {
        const raw = base64ToBuf(b64);
        if (raw.byteLength !== 32) throw new Error("Invalid AES-256 conversation key length");
        return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
    }

    async function generateKeyBase64() {
        const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
        return bufToBase64(await crypto.subtle.exportKey("raw", key));
    }

    async function fetchOrCreateConversationKeyB64(myId, partnerId) {
        const [user1, user2] = orderedPair(myId, partnerId);
        const { data, error } = await sb
            .from("conversation_keys")
            .select("encryption_key")
            .eq("user1", user1)
            .eq("user2", user2)
            .maybeSingle();
        if (error) throw error;
        if (data?.encryption_key) return data.encryption_key;

        const newKeyB64 = await generateKeyBase64();
        const { error: insertError } = await sb
            .from("conversation_keys")
            .insert({ user1, user2, encryption_key: newKeyB64 });
        if (!insertError) return newKeyB64;

        // A concurrent device may have created the unique pair first.
        const { data: existing, error: refetchError } = await sb
            .from("conversation_keys")
            .select("encryption_key")
            .eq("user1", user1)
            .eq("user2", user2)
            .maybeSingle();
        if (refetchError) throw refetchError;
        if (existing?.encryption_key) return existing.encryption_key;
        throw insertError;
    }

    function getConversationKey(myId, partnerId) {
        if (!crypto?.subtle || !myId || !partnerId || myId === partnerId) {
            return Promise.reject(new Error("Secure message encryption is unavailable"));
        }
        const cacheId = cacheKey(myId, partnerId);
        if (!conversationKeyCache.has(cacheId)) {
            conversationKeyCache.set(
                cacheId,
                fetchOrCreateConversationKeyB64(myId, partnerId)
                    .then(importKeyFromBase64)
                    .catch(err => {
                        conversationKeyCache.delete(cacheId);
                        throw err;
                    })
            );
        }
        return conversationKeyCache.get(cacheId);
    }

    function invalidateConversationKey(myId, partnerId) {
        if (partnerId === undefined) {
            // Backwards-compatible form: the sole argument is a partner ID.
            for (const key of conversationKeyCache.keys()) {
                const [cachedMe, cachedPartner] = key.split(":");
                if (cachedMe === myId || cachedPartner === myId) conversationKeyCache.delete(key);
            }
            return;
        }
        conversationKeyCache.delete(cacheKey(myId, partnerId));
    }

    async function encryptString(key, plaintext, context) {
        if (!crypto?.subtle || !key) throw new Error("Secure encryption is unavailable");
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const aad = messageAad(context);
        const ciphertext = await crypto.subtle.encrypt(
            { name: "AES-GCM", iv, additionalData: aad, tagLength: 128 },
            key,
            encoder.encode(String(plaintext))
        );
        return { ciphertext: bufToBase64(ciphertext), iv: `v2.${bufToBase64(iv)}`, version: 2 };
    }

    async function decryptString(key, ciphertextB64, ivB64, context) {
        try {
            if (!crypto?.subtle || !key || !ciphertextB64 || !ivB64) return null;
            const isV2 = ivB64.startsWith("v2.");
            const ivValue = isV2 ? ivB64.slice(3) : ivB64;
            const params = { name: "AES-GCM", iv: new Uint8Array(base64ToBuf(ivValue)), tagLength: 128 };
            // Old rows are decrypted without AAD; v2 rows must have their
            // original metadata or authentication fails closed.
            if (isV2) params.additionalData = messageAad(context);
            const plainBuf = await crypto.subtle.decrypt(params, key, base64ToBuf(ciphertextB64));
            return new TextDecoder("utf-8", { fatal: true }).decode(plainBuf);
        } catch (e) {
            if (!loggedDecryptNotice) {
                loggedDecryptNotice = true;
                console.info("Сообщение не прошло проверку шифрования или создано старой схемой.");
            }
            return null;
        }
    }

    return {
        getConversationKey,
        invalidateConversationKey,
        encryptString,
        decryptString,
        isReady: () => !!(window.isSecureContext && window.crypto?.subtle)
    };
})();
