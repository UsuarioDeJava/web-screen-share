package com.webscreenshare.mobile

import android.net.Uri
import android.os.Build
import org.json.JSONObject
import java.io.IOException
import java.net.DatagramSocket
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.URL

/** Porta do app do PC pro WSS Mobile (veja PROTOCOLO.md). */
const val DEFAULT_PORT = 38218

class PcError(val status: Int, message: String) : IOException(message)

class Response(val status: Int, val body: String)

/** Conversa com o app do PC na rede local. Chamadas bloqueantes: use fora da thread principal. */
object PcLink {

    /** "192.168.0.10" ou "192.168.0.10:1234" -> "192.168.0.10:porta". */
    fun normalize(input: String): String? {
        val s = input.trim().removePrefix("http://").trimEnd('/')
        val m = Regex("""^((?:\d{1,3}\.){3}\d{1,3})(?::(\d{1,5}))?$""").matchEntire(s) ?: return null
        if (m.groupValues[1].split('.').any { it.toInt() > 255 }) return null
        val port = m.groupValues[2].ifEmpty { DEFAULT_PORT.toString() }.toInt()
        if (port !in 1..65535) return null
        return "${m.groupValues[1]}:$port"
    }

    class Qr(val hosts: List<String>, val code: String)

    /** wssmobile://pair?h=192.168.0.10,10.0.0.2&p=38218&c=CODIGO */
    fun parseQr(text: String): Qr? {
        val uri = runCatching { Uri.parse(text.trim()) }.getOrNull() ?: return null
        if (uri.scheme != "wssmobile") return null
        val code = uri.getQueryParameter("c")?.takeIf { it.matches(Regex("^[A-Za-z0-9_-]{16,128}$")) } ?: return null
        val port = uri.getQueryParameter("p") ?: DEFAULT_PORT.toString()
        val hosts = (uri.getQueryParameter("h") ?: "").split(',').mapNotNull { normalize("$it:$port") }
        return if (hosts.isEmpty()) null else Qr(hosts, code)
    }

    fun open(host: String, path: String, method: String = "GET", token: String? = null,
             connectMs: Int = 3000, readMs: Int = 10000): HttpURLConnection {
        val c = URL("http://$host$path").openConnection() as HttpURLConnection
        c.requestMethod = method
        c.connectTimeout = connectMs
        c.readTimeout = readMs
        c.instanceFollowRedirects = false
        c.useCaches = false
        if (token != null) c.setRequestProperty("Authorization", "Bearer $token")
        return c
    }

    fun request(host: String, path: String, method: String = "GET", body: String? = null, token: String? = null,
                headers: Map<String, String> = emptyMap(), connectMs: Int = 3000, readMs: Int = 10000): Response {
        val c = open(host, path, method, token, connectMs, readMs)
        try {
            for ((k, v) in headers) c.setRequestProperty(k, v)
            if (body != null) {
                c.doOutput = true
                c.setRequestProperty("Content-Type", "application/json")
                c.outputStream.use { it.write(body.toByteArray()) }
            }
            val status = c.responseCode
            val stream = if (status >= 400) c.errorStream else c.inputStream
            val text = stream?.bufferedReader()?.use { it.readText() } ?: ""
            return Response(status, text)
        } finally {
            c.disconnect()
        }
    }

    fun message(r: Response, fallback: String): String =
        r.body.trim().takeIf { it.isNotEmpty() && it.length < 200 && !it.startsWith("{") && !it.startsWith("<") } ?: fallback

    /** Nome do PC, se nesse endereço estiver o app. */
    fun info(host: String): String {
        val r = request(host, "/mobile", connectMs = 2000, readMs = 3000)
        if (r.status != 200) throw PcError(r.status, "Não é o app do PC")
        val json = JSONObject(r.body)
        if (json.optString("app") != "wss-mobile") throw PcError(0, "Não é o app do PC")
        return json.optString("name", "PC")
    }

    class Pairing(val token: String, val name: String)

    /** Com código (QR) entra na hora; sem código, o PC pergunta e a resposta demora até ~60 s. */
    fun pair(host: String, code: String?): Pairing {
        val body = JSONObject().put("device", Build.MODEL ?: "Celular")
        if (code != null) body.put("code", code)
        val r = request(host, "/mobile/pair", "POST", body.toString(), readMs = 70000)
        if (r.status != 200) throw PcError(r.status, message(r, when (r.status) {
            403 -> "Recusado no PC"
            408 -> "Ninguém respondeu no PC"
            else -> "Erro ${r.status}"
        }))
        val json = JSONObject(r.body)
        val token = json.optString("token")
        if (!token.matches(Regex("^[a-f0-9]{64}$"))) throw PcError(0, "Resposta inválida do PC")
        return Pairing(token, json.optString("name", "PC"))
    }

    /** O IP deste celular na rede do PC (pro WebRTC, no lugar do nome .local). */
    fun localIp(host: String): String? = runCatching {
        DatagramSocket().use { s ->
            val ip = host.substringBefore(':')
            s.connect(InetSocketAddress(ip, 9))
            s.localAddress?.hostAddress?.takeIf { it != "0.0.0.0" }
        }
    }.getOrNull()
}
