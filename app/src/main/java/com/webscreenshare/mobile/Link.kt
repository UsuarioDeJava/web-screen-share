package com.webscreenshare.mobile

import org.json.JSONObject
import java.net.HttpURLConnection
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * A conexão com o app do PC: os eventos da sala chegam por um text/event-stream que fica
 * aberto (reconecta sozinho), e o que o celular manda vai por POST, em ordem.
 * listener(tipo, json): "status" {state, error?, ip?} ou "event" (o JSON que veio do PC).
 */
class Link(private val prefs: Prefs, private val listener: (String, String) -> Unit) {

    private val sender = Executors.newSingleThreadExecutor()
    @Volatile private var run = 0
    @Volatile private var client: String? = null
    @Volatile private var conn: HttpURLConnection? = null
    private var thread: Thread? = null

    private fun status(state: String, error: String? = null, ip: String? = null) {
        val json = JSONObject().put("state", state)
        if (error != null) json.put("error", error)
        if (ip != null) json.put("ip", ip)
        listener("status", json.toString())
    }

    @Synchronized
    fun connect() {
        val mine = ++run
        conn?.disconnect()
        thread = Thread({ loop(mine) }, "wss-events").apply { isDaemon = true; start() }
    }

    @Synchronized
    fun disconnect() {
        run++
        client = null
        conn?.disconnect()
        conn = null
    }

    private fun loop(mine: Int) {
        var delay = 1000L
        while (run == mine) {
            val host = prefs.host
            val token = prefs.token
            if (host == null || token == null) { status("unpaired"); return }
            status("connecting")
            try {
                val c = PcLink.open(host, "/mobile/events", token = token, connectMs = 4000, readMs = 45000)
                conn = c
                val code = c.responseCode
                if (code == 401) {
                    val text = c.errorStream?.bufferedReader()?.use { it.readText() } ?: ""
                    status("unpaired", PcLink.message(Response(code, text), "Pareamento removido no PC"))
                    return
                }
                if (code != 200) {
                    val text = c.errorStream?.bufferedReader()?.use { it.readText() } ?: ""
                    status("waiting", PcLink.message(Response(code, text), "Erro $code"))
                } else {
                    delay = 1000L
                    status("open", ip = PcLink.localIp(host))
                    c.inputStream.bufferedReader().use { reader ->
                        val data = StringBuilder()
                        while (run == mine) {
                            val line = reader.readLine() ?: break
                            when {
                                line.isEmpty() -> if (data.isNotEmpty()) { dispatch(data.toString()); data.setLength(0) }
                                line.startsWith("data:") -> data.append(line.removePrefix("data:").trimStart())
                            }
                        }
                    }
                    if (run == mine) status("waiting", "Conexão com o PC caiu")
                }
            } catch (e: Exception) {
                if (run == mine) status("waiting", "PC não encontrado na rede")
            } finally {
                conn?.disconnect()
                conn = null
                client = null
            }
            if (run != mine) return
            try { Thread.sleep(delay) } catch (_: InterruptedException) { return }
            delay = minOf(delay * 2, 5000L)
        }
    }

    private fun dispatch(text: String) {
        val json = runCatching { JSONObject(text) }.getOrNull() ?: return
        if (json.optString("type") == "hello") client = json.optString("client")
        listener("event", text)
    }

    /** Manda uma mensagem pra sala (ordem garantida). Sem conexão, descarta. */
    fun send(json: String) {
        sender.execute {
            val id = client ?: return@execute
            val host = prefs.host ?: return@execute
            val token = prefs.token ?: return@execute
            try {
                val r = PcLink.request(host, "/mobile/send", "POST", json, token, mapOf("X-Client" to id), readMs = 8000)
                // A conexão de eventos mudou (o PC reiniciou a sala): reconecta.
                if (r.status == 409 && client == id) connect()
            } catch (_: Exception) {
            }
        }
    }

    fun close() {
        disconnect()
        sender.shutdown()
        runCatching { sender.awaitTermination(200, TimeUnit.MILLISECONDS) }
    }
}
