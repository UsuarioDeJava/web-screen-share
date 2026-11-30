package com.webscreenshare.mobile

import android.content.Context

class Prefs(context: Context) {
    private val p = context.getSharedPreferences("wssmobile", Context.MODE_PRIVATE)

    /** "ip:porta" do PC pareado. */
    var host: String?
        get() = p.getString("host", null)
        set(v) = p.edit().putString("host", v).apply()

    var token: String?
        get() = p.getString("token", null)
        set(v) = p.edit().putString("token", v).apply()

    var pcName: String?
        get() = p.getString("pcName", null)
        set(v) = p.edit().putString("pcName", v).apply()

    /** Preferências da interface (JSON guardado pela página: volumes, aba, etc.). */
    var ui: String
        get() = p.getString("ui", "{}") ?: "{}"
        set(v) = p.edit().putString("ui", v).apply()

    fun forget() = p.edit().remove("host").remove("token").remove("pcName").apply()
}
