using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using Microsoft.Win32;

// Quais janelas são jogos (pro seletor do app separar Telas, Janelas e Jogos).
// É jogo: o programa fica na biblioteca de um lançador (Steam, Epic, GOG, Xbox, EA, Ubisoft,
// Riot, itch) ou ocupa o monitor inteiro com uma biblioteca gráfica (Direct3D, Vulkan,
// OpenGL) carregada. Bloqueado pela lista de compatibilidade (anti-cheat, Chromium...) nunca é.
internal static class GameDetect {
  [StructLayout(LayoutKind.Sequential)] private struct Rect { public int left, top, right, bottom; }
  [StructLayout(LayoutKind.Sequential)] private struct MonitorInfo { public int size; public Rect monitor, work; public uint flags; }
  [DllImport("user32.dll")] private static extern bool IsWindow(IntPtr window);
  [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
  [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr window, out Rect rect);
  [DllImport("user32.dll")] private static extern IntPtr MonitorFromWindow(IntPtr window, uint flags);
  [DllImport("user32.dll")] private static extern bool GetMonitorInfoW(IntPtr monitor, ref MonitorInfo info);
  [DllImport("user32.dll")] private static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] private static extern bool SetProcessDpiAwarenessContext(IntPtr context);
  [DllImport("kernel32.dll", SetLastError = true)] private static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] private static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] private static extern bool QueryFullProcessImageNameW(IntPtr process, uint flags, StringBuilder name, ref uint size);
  [DllImport("psapi.dll", SetLastError = true)] private static extern bool EnumProcessModulesEx(IntPtr process, [Out] IntPtr[] modules, uint size, out uint needed, uint filter);
  [DllImport("psapi.dll", CharSet = CharSet.Unicode)] private static extern uint GetModuleBaseNameW(IntPtr process, IntPtr module, StringBuilder name, uint size);
  private const uint QueryLimited = 0x1000, QueryInformation = 0x0400, VmRead = 0x0010;

  private static readonly string[] Graphics = { "d3d9.dll", "d3d10.dll", "d3d10_1.dll", "d3d11.dll", "d3d12.dll", "vulkan-1.dll", "opengl32.dll" };
  // Pastas de jogos dos lançadores (pedaço do caminho, em minúsculas). Fora: os próprios lançadores.
  private static readonly string[][] Folders = {
    new[] { @"\steamapps\common\", "steam" }, new[] { @"\epic games\", "epic" }, new[] { @"\gog galaxy\games\", "gog" },
    new[] { @"\gog games\", "gog" }, new[] { @"\xboxgames\", "xbox" }, new[] { @"\ea games\", "ea" },
    new[] { @"\ubisoft game launcher\games\", "ubisoft" }, new[] { @"\riot games\", "riot" }, new[] { @"\itch\apps\", "itch" }
  };
  private static readonly string[] Launchers = { @"\epic games\launcher\", @"\riot games\riot client\" };

  // windows: hwnds escolhidos pelo app (as janelas do seletor). Saída: uma ficha por janela.
  internal static List<Dictionary<string, object>> Classify(string hookDirectory, IEnumerable<IntPtr> windows) {
    try { if (!SetProcessDpiAwarenessContext(new IntPtr(-4))) SetProcessDPIAware(); } catch (EntryPointNotFoundException) { SetProcessDPIAware(); }
    List<KeyValuePair<string, string>> libraries = Libraries();
    List<Dictionary<string, object>> result = new List<Dictionary<string, object>>();
    foreach (IntPtr window in windows) {
      Dictionary<string, object> r = new Dictionary<string, object>();
      r["hwnd"] = window.ToInt64().ToString();
      result.Add(r);
      uint pid;
      if (!IsWindow(window) || GetWindowThreadProcessId(window, out pid) == 0 || pid == 0) { r["missing"] = true; r["game"] = false; continue; }
      string path = ImagePath(pid);
      r["pid"] = pid; r["path"] = path;
      string blocked = GameCompatibility.Blocked(hookDirectory, window, path);
      r["blocked"] = blocked;
      string reason = null;
      if (blocked == null) {
        reason = Library(path, libraries);
        if (reason == null && Fullscreen(window) && UsesGraphics(pid)) reason = "fullscreen";
      }
      r["game"] = reason != null; r["reason"] = reason;
    }
    return result;
  }

  private static string ImagePath(uint pid) {
    IntPtr process = OpenProcess(QueryLimited, false, pid);
    if (process == IntPtr.Zero) return null;
    try {
      StringBuilder name = new StringBuilder(1024); uint size = (uint)name.Capacity;
      return QueryFullProcessImageNameW(process, 0, name, ref size) ? name.ToString() : null;
    } finally { CloseHandle(process); }
  }

  // Bibliotecas de verdade (Steam em qualquer disco, jogos da Epic em qualquer pasta) e as
  // pastas padrão dos lançadores. Chave: começo do caminho (minúsculas); valor: lançador.
  internal static List<KeyValuePair<string, string>> Libraries() {
    List<KeyValuePair<string, string>> found = new List<KeyValuePair<string, string>>();
    try {
      using (RegistryKey key = Registry.CurrentUser.OpenSubKey(@"Software\Valve\Steam")) {
        string steam = key == null ? null : key.GetValue("SteamPath") as string;
        if (!String.IsNullOrEmpty(steam)) {
          steam = steam.Replace('/', '\\');
          found.Add(new KeyValuePair<string, string>(Folder(Path.Combine(steam, @"steamapps\common")), "steam"));
          string vdf = Path.Combine(steam, @"steamapps\libraryfolders.vdf");
          if (File.Exists(vdf)) foreach (string library in SteamLibraries(File.ReadAllText(vdf)))
            found.Add(new KeyValuePair<string, string>(Folder(Path.Combine(library, @"steamapps\common")), "steam"));
        }
      }
    } catch (Exception) { }
    try {
      string manifests = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), @"Epic\EpicGamesLauncher\Data\Manifests");
      if (Directory.Exists(manifests)) {
        JavaScriptSerializer json = new JavaScriptSerializer();
        foreach (string file in Directory.GetFiles(manifests, "*.item")) {
          try {
            string location = EpicLocation(File.ReadAllText(file), json);
            if (!String.IsNullOrEmpty(location)) found.Add(new KeyValuePair<string, string>(Folder(location), "epic"));
          } catch (Exception) { }
        }
      }
    } catch (Exception) { }
    return found;
  }

  // Os "path" do libraryfolders.vdf da Steam (cada disco com jogos).
  internal static List<string> SteamLibraries(string vdf) {
    List<string> list = new List<string>();
    foreach (Match m in Regex.Matches(vdf, "\"path\"\\s+\"((?:[^\"\\\\]|\\\\.)*)\"")) list.Add(m.Groups[1].Value.Replace("\\\\", "\\"));
    return list;
  }

  // O InstallLocation de um manifesto (.item) da Epic.
  internal static string EpicLocation(string manifest, JavaScriptSerializer json) {
    Dictionary<string, object> item = json.Deserialize<Dictionary<string, object>>(manifest);
    object value;
    return item != null && item.TryGetValue("InstallLocation", out value) ? value as string : null;
  }

  private static string Folder(string path) {
    string full = path.Replace('/', '\\').TrimEnd('\\') + "\\";
    return full.ToLowerInvariant();
  }

  internal static string Library(string path, List<KeyValuePair<string, string>> libraries) {
    if (String.IsNullOrEmpty(path)) return null;
    string lower = path.ToLowerInvariant();
    foreach (string launcher in Launchers) if (lower.Contains(launcher)) return null;
    foreach (KeyValuePair<string, string> library in libraries) if (lower.StartsWith(library.Key, StringComparison.Ordinal)) return library.Value;
    foreach (string[] folder in Folders) if (lower.Contains(folder[0])) return folder[1];
    return null;
  }

  // A janela cobre o monitor inteiro (tela cheia ou janela sem borda do tamanho da tela).
  private static bool Fullscreen(IntPtr window) {
    Rect rect;
    if (!GetWindowRect(window, out rect)) return false;
    IntPtr monitor = MonitorFromWindow(window, 0);
    if (monitor == IntPtr.Zero) return false;
    MonitorInfo info = new MonitorInfo(); info.size = Marshal.SizeOf(typeof(MonitorInfo));
    if (!GetMonitorInfoW(monitor, ref info)) return false;
    return rect.left <= info.monitor.left && rect.top <= info.monitor.top && rect.right >= info.monitor.right && rect.bottom >= info.monitor.bottom;
  }

  private static bool UsesGraphics(uint pid) {
    IntPtr process = OpenProcess(QueryInformation | VmRead, false, pid);
    if (process == IntPtr.Zero) return false;
    try {
      IntPtr[] modules = new IntPtr[1024]; uint needed;
      if (!EnumProcessModulesEx(process, modules, (uint)(IntPtr.Size * modules.Length), out needed, 3)) return false;
      int count = Math.Min(modules.Length, (int)(needed / IntPtr.Size));
      StringBuilder name = new StringBuilder(260);
      for (int i = 0; i < count; i++) {
        name.Length = 0;
        if (GetModuleBaseNameW(process, modules[i], name, (uint)name.Capacity) == 0) continue;
        string module = name.ToString();
        foreach (string graphics in Graphics) if (String.Equals(module, graphics, StringComparison.OrdinalIgnoreCase)) return true;
      }
      return false;
    } finally { CloseHandle(process); }
  }
}
