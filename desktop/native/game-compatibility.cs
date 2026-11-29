using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;

// Onde a captura de jogo nem tenta: anti-cheat que trava (ou bane) com o gancho, e programas
// em que o gancho não pega. A lista do OBS (compatibility.json, a mesma que ele usa pra
// avisar) e mais alguns daqui. Bloqueado = o app usa a captura normal da janela.
internal static class GameCompatibility {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassNameW(IntPtr window, StringBuilder name, int size);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowTextW(IntPtr window, StringBuilder text, int size);

  // Vanguard (Riot) trava qualquer gancho; os outros são do próprio Windows, lançadores e
  // programas que o OBS também não engancha.
  private static readonly string[] Extra = {
    "valorant-win64-shipping.exe", "valorant.exe", "league of legends.exe", "leagueclient.exe", "leagueclientux.exe", "riotclientservices.exe", "riotclientux.exe",
    "explorer.exe", "steam.exe", "steamwebhelper.exe", "battle.net.exe", "galaxyclient.exe", "skype.exe", "uplay.exe", "origin.exe", "eadesktop.exe",
    "devenv.exe", "taskmgr.exe", "systemsettings.exe", "applicationframehost.exe", "cmd.exe", "windowsterminal.exe", "shellexperiencehost.exe",
    "winstore.app.exe", "searchui.exe", "searchhost.exe", "lockapp.exe", "startmenuexperiencehost.exe", "textinputhost.exe",
    "obs64.exe", "obs32.exe", "discord.exe", "chrome.exe", "msedge.exe", "firefox.exe", "opera.exe", "brave.exe"
  };

  // Motivo pra não tentar, ou null se pode.
  internal static string Blocked(string hookDirectory, IntPtr window, string executable) {
    string exe = Path.GetFileName(executable ?? "");
    foreach (string name in Extra) if (String.Equals(name, exe, StringComparison.OrdinalIgnoreCase)) return exe + " não aceita a captura de jogo.";
    StringBuilder cls = new StringBuilder(256), title = new StringBuilder(512);
    GetClassNameW(window, cls, cls.Capacity);
    GetWindowTextW(window, title, title.Capacity);
    foreach (Dictionary<string, object> entry in BlockedEntries(hookDirectory)) {
      if (Matches(entry, exe, cls.ToString(), title.ToString())) return Text(entry, "name") + " não aceita a captura de jogo.";
    }
    return null;
  }

  // As entradas "GameCapture.Blocked" do compatibility.json do OBS (lidas uma vez só).
  private static List<Dictionary<string, object>> blockedEntries;
  private static List<Dictionary<string, object>> BlockedEntries(string hookDirectory) {
    if (blockedEntries != null) return blockedEntries;
    List<Dictionary<string, object>> found = new List<Dictionary<string, object>>();
    try {
      string path = Path.Combine(hookDirectory, "compatibility.json");
      if (File.Exists(path)) {
        JavaScriptSerializer json = new JavaScriptSerializer(); json.MaxJsonLength = 1048576;
        Dictionary<string, object> root = json.Deserialize<Dictionary<string, object>>(File.ReadAllText(path));
        object list;
        if (root.TryGetValue("entries", out list) && list is ArrayList) {
          foreach (object item in (ArrayList)list) {
            Dictionary<string, object> entry = item as Dictionary<string, object>;
            if (entry == null || !True(entry, "game_capture")) continue;
            if (Text(entry, "translation_key").IndexOf("GameCapture.Blocked", StringComparison.Ordinal) < 0) continue;
            found.Add(entry);
          }
        }
      }
    } catch (Exception) { }
    blockedEntries = found;
    return found;
  }

  // match_flags do OBS: 1 executável, 2 título, 4 classe da janela (todos os marcados batem).
  private static bool Matches(Dictionary<string, object> entry, string exe, string cls, string title) {
    int flags = entry.ContainsKey("match_flags") ? Convert.ToInt32(entry["match_flags"]) : 0;
    if (flags == 0) return false;
    if ((flags & 1) != 0 && !String.Equals(Text(entry, "executable"), exe, StringComparison.OrdinalIgnoreCase)) return false;
    if ((flags & 2) != 0 && !String.Equals(Text(entry, "window_title"), title, StringComparison.Ordinal)) return false;
    if ((flags & 4) != 0 && !String.Equals(Text(entry, "window_class"), cls, StringComparison.Ordinal)) return false;
    return true;
  }
  private static string Text(Dictionary<string, object> entry, string key) { object v; return entry.TryGetValue(key, out v) && v is string ? (string)v : ""; }
  private static bool True(Dictionary<string, object> entry, string key) { object v; return entry.TryGetValue(key, out v) && v is bool && (bool)v; }
}
