using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

// Monitor virtual (Virtual Display Driver, MIT, https://github.com/VirtualDrivers/Virtual-Display-Driver):
// um monitor de mentira que o Windows trata como de verdade. Fica instalado e desconectado da
// área de trabalho. Ao transmitir, liga na resolução escolhida, à direita das telas; ao parar,
// desliga. Ligar e desligar não precisam de administrador; instalar, sim (uma vez).
//   --vdisplay status                         estado (JSON no stdout)
//   --vdisplay on <largura> <altura> <hz>     liga (ou muda a resolução) e responde o estado
//   --vdisplay off                            desliga
//   --vdisplay install <pasta do driver> <arquivo de resposta>    (como administrador)
//   --vdisplay uninstall <arquivo de resposta>                    (como administrador)
//   --vdisplay reinstall <pasta do driver> <arquivo de resposta>  (como administrador: remove e instala)
// O driver só lê as configurações quando carrega: as resoluções comuns vão todas no arquivo na
// hora de instalar (C:\VirtualDisplayDriver\vdd_settings.xml).
internal static class VirtualDisplay {
  internal const string HardwareId = "Root\\MttVDD";
  private static readonly Guid DisplayClass = new Guid("4d36e968-e325-11ce-bfc1-08002be10318");
  internal const string SettingsFolder = "C:\\VirtualDisplayDriver";
  private const string Marker = "web-screen-share";
  // Resoluções que dá pra escolher (a mesma lista do app). Todas com as taxas globais.
  internal static readonly int[,] Resolutions = {
    { 1280, 720 }, { 1366, 768 }, { 1600, 900 }, { 1920, 1080 }, { 1920, 1200 }, { 2560, 1080 },
    { 2560, 1440 }, { 2560, 1600 }, { 3440, 1440 }, { 3840, 2160 } };
  internal static readonly int[] Rates = { 30, 60, 75, 90, 100, 120, 144, 165, 240 };

  [StructLayout(LayoutKind.Sequential)] private struct DevInfo { public uint size; public Guid classGuid; public uint devInst; public IntPtr reserved; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] private struct DisplayDevice {
    public int cb;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string name;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string description;
    public int state;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string id;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string key;
  }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] private struct DevMode {
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string deviceName;
    public short specVersion, driverVersion, size, driverExtra;
    public int fields, positionX, positionY, orientation, fixedOutput;
    public short color, duplex, yResolution, ttOption, collate;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string formName;
    public short logPixels;
    public int bitsPerPel, pelsWidth, pelsHeight, displayFlags, displayFrequency, icmMethod, icmIntent, mediaType, ditherType, reserved1, reserved2, panningWidth, panningHeight;
  }
  [DllImport("setupapi.dll", SetLastError = true)] private static extern IntPtr SetupDiGetClassDevs(ref Guid classGuid, IntPtr enumerator, IntPtr parent, uint flags);
  [DllImport("setupapi.dll", SetLastError = true)] private static extern bool SetupDiEnumDeviceInfo(IntPtr set, uint index, ref DevInfo data);
  [DllImport("setupapi.dll", SetLastError = true, CharSet = CharSet.Unicode)] private static extern bool SetupDiGetDeviceRegistryProperty(IntPtr set, ref DevInfo data, uint property, out uint type, byte[] buffer, uint size, out uint required);
  [DllImport("setupapi.dll", SetLastError = true)] private static extern bool SetupDiDestroyDeviceInfoList(IntPtr set);
  [DllImport("setupapi.dll", SetLastError = true)] private static extern IntPtr SetupDiCreateDeviceInfoList(ref Guid classGuid, IntPtr parent);
  [DllImport("setupapi.dll", SetLastError = true, CharSet = CharSet.Unicode)] private static extern bool SetupDiCreateDeviceInfo(IntPtr set, string name, ref Guid classGuid, string description, IntPtr parent, uint flags, ref DevInfo data);
  [DllImport("setupapi.dll", SetLastError = true, CharSet = CharSet.Unicode)] private static extern bool SetupDiSetDeviceRegistryProperty(IntPtr set, ref DevInfo data, uint property, byte[] buffer, uint size);
  [DllImport("setupapi.dll", SetLastError = true)] private static extern bool SetupDiCallClassInstaller(uint function, IntPtr set, ref DevInfo data);
  [DllImport("newdev.dll", SetLastError = true, CharSet = CharSet.Unicode)] private static extern bool UpdateDriverForPlugAndPlayDevices(IntPtr parent, string hardwareId, string infPath, uint flags, out bool reboot);
  [DllImport("cfgmgr32.dll")] private static extern int CM_Get_DevNode_Status(out uint status, out uint problem, uint devInst, uint flags);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern bool EnumDisplayDevices(string device, uint index, ref DisplayDevice info, uint flags);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern bool EnumDisplaySettings(string device, int mode, ref DevMode info);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "ChangeDisplaySettingsExW")] private static extern int ChangeMode(string device, ref DevMode mode, IntPtr window, uint flags, IntPtr param);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "ChangeDisplaySettingsExW")] private static extern int ApplyModes(string device, IntPtr mode, IntPtr window, uint flags, IntPtr param);
  private const uint PresentOnly = 0x2, HardwareIdProperty = 0x1, GenerateId = 0x1, RegisterDevice = 0x19, RemoveDevice = 0x5, ForceInstall = 0x1;
  private const uint Started = 0x8, HasProblem = 0x400, Attached = 0x1, Primary = 0x4;
  private const int CurrentSettings = -1, PositionField = 0x20, WidthField = 0x80000, HeightField = 0x100000, RateField = 0x400000;
  private const uint UpdateRegistry = 0x1, NoReset = 0x10000000;

  internal static int Run(string[] args, JavaScriptSerializer json) {
    FollowCaptureSource.UsePhysicalPixels();
    Dictionary<string, object> result;
    string command = args[1];
    try {
      if (command == "status" && args.Length == 2) result = Status();
      else if (command == "on" && args.Length == 5) result = On(Number(args[2], 640, 7680), Number(args[3], 480, 4320), Number(args[4], 24, 360));
      else if (command == "off" && args.Length == 2) result = Off();
      else if (command == "install" && args.Length == 4) { result = Install(args[2]); File.WriteAllText(args[3], json.Serialize(result)); }
      else if (command == "uninstall" && args.Length == 3) { result = Uninstall(); File.WriteAllText(args[2], json.Serialize(result)); }
      else if (command == "reinstall" && args.Length == 4) { result = Reinstall(args[2]); File.WriteAllText(args[3], json.Serialize(result)); }
      else throw new ArgumentException("invalid vdisplay invocation");
    } catch (Exception error) {
      result = new Dictionary<string, object> { { "ok", false }, { "error", error.Message } };
      if ((command == "install" || command == "reinstall") && args.Length == 4) try { File.WriteAllText(args[3], json.Serialize(result)); } catch { }
      if (command == "uninstall" && args.Length == 3) try { File.WriteAllText(args[2], json.Serialize(result)); } catch { }
    }
    Console.WriteLine(json.Serialize(result));
    object ok;
    return result.TryGetValue("ok", out ok) && ok is bool && (bool)ok ? 0 : 1;
  }
  private static int Number(string text, int min, int max) {
    int value;
    if (!Int32.TryParse(text, out value) || value < min || value > max) throw new ArgumentException("invalid number " + text);
    return value;
  }

  // ---- o aparelho (o "adaptador" Virtual Display Driver no Gerenciador de Dispositivos)

  private static bool HasHardwareId(IntPtr set, ref DevInfo info) {
    byte[] buffer = new byte[2048]; uint type, required;
    if (!SetupDiGetDeviceRegistryProperty(set, ref info, HardwareIdProperty, out type, buffer, (uint)buffer.Length, out required)) return false;
    foreach (string id in Encoding.Unicode.GetString(buffer, 0, (int)Math.Min(required, (uint)buffer.Length)).Split('\0'))
      if (String.Equals(id, HardwareId, StringComparison.OrdinalIgnoreCase)) return true;
    return false;
  }
  // devInst do aparelho (0: não tem).
  private static uint FindDevice() {
    Guid cls = DisplayClass;
    IntPtr set = SetupDiGetClassDevs(ref cls, IntPtr.Zero, IntPtr.Zero, PresentOnly);
    if (set == new IntPtr(-1)) return 0;
    try {
      DevInfo info = new DevInfo { size = (uint)Marshal.SizeOf(typeof(DevInfo)) };
      for (uint i = 0; SetupDiEnumDeviceInfo(set, i, ref info); i++) if (HasHardwareId(set, ref info)) return info.devInst;
      return 0;
    } finally { SetupDiDestroyDeviceInfoList(set); }
  }

  // ---- a tela no Windows (\\.\DISPLAYn do adaptador do driver)

  private static DisplayDevice? FindSource() {
    for (uint i = 0; i < 64; i++) {
      DisplayDevice d = new DisplayDevice { cb = Marshal.SizeOf(typeof(DisplayDevice)) };
      if (!EnumDisplayDevices(null, i, ref d, 0)) break;
      string id = (d.id ?? "").ToUpperInvariant(), description = d.description ?? "";
      if (id.Contains("MTTVDD") || description.IndexOf("Virtual Display Driver", StringComparison.OrdinalIgnoreCase) >= 0) return d;
    }
    return null;
  }

  internal static Dictionary<string, object> Status() {
    Dictionary<string, object> r = new Dictionary<string, object>();
    uint device = FindDevice();
    r["installed"] = device != 0;
    if (device != 0) {
      uint status, problem;
      if (CM_Get_DevNode_Status(out status, out problem, device, 0) == 0) {
        r["started"] = (status & Started) != 0;
        r["problem"] = (status & HasProblem) != 0 ? (int)problem : 0;
      }
    }
    DisplayDevice? source = FindSource();
    r["ready"] = source.HasValue;
    if (source.HasValue) {
      r["name"] = source.Value.name;
      bool attached = (source.Value.state & Attached) != 0;
      r["attached"] = attached;
      if (attached) {
        DevMode mode = new DevMode { size = (short)Marshal.SizeOf(typeof(DevMode)) };
        if (EnumDisplaySettings(source.Value.name, CurrentSettings, ref mode)) {
          r["left"] = mode.positionX; r["top"] = mode.positionY; r["width"] = mode.pelsWidth; r["height"] = mode.pelsHeight; r["refresh"] = mode.displayFrequency;
        }
      }
    }
    r["ok"] = true;
    return r;
  }

  // À direita de todas as telas ligadas, alinhado em cima com a principal.
  private static int RightEdge(string except) {
    int right = 0;
    for (uint i = 0; i < 64; i++) {
      DisplayDevice d = new DisplayDevice { cb = Marshal.SizeOf(typeof(DisplayDevice)) };
      if (!EnumDisplayDevices(null, i, ref d, 0)) break;
      if ((d.state & Attached) == 0 || d.name == except) continue;
      DevMode mode = new DevMode { size = (short)Marshal.SizeOf(typeof(DevMode)) };
      if (EnumDisplaySettings(d.name, CurrentSettings, ref mode)) right = Math.Max(right, mode.positionX + mode.pelsWidth);
    }
    return right;
  }

  private static int SetMode(string name, int x, int y, int width, int height, int rate) {
    DevMode mode = new DevMode { size = (short)Marshal.SizeOf(typeof(DevMode)) };
    mode.fields = PositionField | WidthField | HeightField | (rate > 0 ? RateField : 0);
    mode.positionX = x; mode.positionY = y; mode.pelsWidth = width; mode.pelsHeight = height; mode.displayFrequency = rate;
    int code = ChangeMode(name, ref mode, IntPtr.Zero, UpdateRegistry | NoReset, IntPtr.Zero);
    if (code != 0) return code;
    return ApplyModes(null, IntPtr.Zero, IntPtr.Zero, 0, IntPtr.Zero);
  }

  internal static Dictionary<string, object> On(int width, int height, int rate) {
    DisplayDevice? source = FindSource();
    if (!source.HasValue) {
      Dictionary<string, object> missing = Status();
      missing["ok"] = false;
      missing["error"] = FindDevice() == 0 ? "O monitor virtual não está instalado." : "O driver do monitor virtual não ligou.";
      return missing;
    }
    string name = source.Value.name;
    bool attached = (source.Value.state & Attached) != 0;
    int x = RightEdge(name), y = 0;
    if (attached) {
      DevMode now = new DevMode { size = (short)Marshal.SizeOf(typeof(DevMode)) };
      if (EnumDisplaySettings(name, CurrentSettings, ref now)) { x = now.positionX; y = now.positionY; }
    }
    int code = SetMode(name, x, y, width, height, rate);
    // A taxa pedida não existe (ex.: 165 Hz num driver antigo): fica com 60.
    if (code != 0 && rate != 60) code = SetMode(name, x, y, width, height, 60);
    Dictionary<string, object> r = null;
    for (int i = 0; i < 30; i++) {
      r = Status();
      object on;
      if (r.TryGetValue("attached", out on) && (bool)on) break;
      Thread.Sleep(100);
    }
    r["changeCode"] = code;
    object up;
    r["ok"] = code == 0 && r.TryGetValue("attached", out up) && (bool)up;
    if (!(bool)r["ok"]) r["error"] = "O Windows não ligou o monitor virtual (" + code + ").";
    return r;
  }

  internal static Dictionary<string, object> Off() {
    DisplayDevice? source = FindSource();
    if (!source.HasValue || (source.Value.state & Attached) == 0) { Dictionary<string, object> idle = Status(); idle["ok"] = true; return idle; }
    if ((source.Value.state & Primary) != 0) throw new InvalidOperationException("O monitor virtual é a tela principal: troque a principal antes.");
    int code = SetMode(source.Value.name, 0, 0, 0, 0, 0);
    Dictionary<string, object> r = null;
    for (int i = 0; i < 30; i++) {
      r = Status();
      object on;
      if (!r.TryGetValue("attached", out on) || !(bool)on) break;
      Thread.Sleep(100);
    }
    r["changeCode"] = code;
    object still;
    r["ok"] = !(r.TryGetValue("attached", out still) && (bool)still);
    if (!(bool)r["ok"]) r["error"] = "O Windows não desligou o monitor virtual (" + code + ").";
    return r;
  }

  // ---- instalar (como administrador)

  internal static string SettingsXml() {
    StringBuilder xml = new StringBuilder();
    xml.Append("<?xml version='1.0' encoding='utf-8'?>\r\n<!-- " + Marker + ": o monitor virtual do app (resoluções comuns; ele só liga na área de trabalho enquanto transmite) -->\r\n<vdd_settings>\r\n");
    xml.Append("    <monitors>\r\n        <count>1</count>\r\n    </monitors>\r\n    <gpu>\r\n        <friendlyname>default</friendlyname>\r\n    </gpu>\r\n    <global>\r\n");
    foreach (int rate in Rates) if (rate != 60) xml.Append("        <g_refresh_rate>" + rate + "</g_refresh_rate>\r\n");
    xml.Append("    </global>\r\n    <resolutions>\r\n");
    for (int i = 0; i < Resolutions.GetLength(0); i++)
      xml.Append("        <resolution>\r\n            <width>" + Resolutions[i, 0] + "</width>\r\n            <height>" + Resolutions[i, 1] + "</height>\r\n            <refresh_rate>60</refresh_rate>\r\n        </resolution>\r\n");
    xml.Append("    </resolutions>\r\n    <options>\r\n        <CustomEdid>false</CustomEdid>\r\n        <PreventSpoof>false</PreventSpoof>\r\n        <EdidCeaOverride>false</EdidCeaOverride>\r\n");
    xml.Append("        <HardwareCursor>true</HardwareCursor>\r\n        <SDR10bit>false</SDR10bit>\r\n        <HDRPlus>false</HDRPlus>\r\n        <logging>false</logging>\r\n        <debuglogging>false</debuglogging>\r\n    </options>\r\n</vdd_settings>\r\n");
    return xml.ToString();
  }

  internal static Dictionary<string, object> Install(string folder) {
    string inf = Path.Combine(Path.GetFullPath(folder), "MttVDD.inf");
    foreach (string file in new[] { "MttVDD.inf", "MttVDD.dll", "mttvdd.cat" })
      if (!File.Exists(Path.Combine(folder, file))) throw new FileNotFoundException("Falta o arquivo do driver: " + file);
    Dictionary<string, object> r = new Dictionary<string, object>();
    // As configurações: as nossas, a não ser que a pessoa já use o driver com as dela.
    string settings = Path.Combine(SettingsFolder, "vdd_settings.xml");
    bool own = !File.Exists(settings) || File.ReadAllText(settings).Contains(Marker);
    if (own) { Directory.CreateDirectory(SettingsFolder); File.WriteAllText(settings, SettingsXml(), new UTF8Encoding(false)); }
    r["settings"] = own ? "app" : "kept";
    uint existing = FindDevice();
    r["existed"] = existing != 0;
    bool reboot = false;
    if (existing == 0) {
      Guid cls = DisplayClass;
      IntPtr set = SetupDiCreateDeviceInfoList(ref cls, IntPtr.Zero);
      if (set == new IntPtr(-1)) throw new InvalidOperationException("SetupDiCreateDeviceInfoList " + Marshal.GetLastWin32Error());
      try {
        DevInfo info = new DevInfo { size = (uint)Marshal.SizeOf(typeof(DevInfo)) };
        if (!SetupDiCreateDeviceInfo(set, "Display", ref cls, null, IntPtr.Zero, GenerateId, ref info)) throw new InvalidOperationException("SetupDiCreateDeviceInfo " + Marshal.GetLastWin32Error());
        byte[] ids = Encoding.Unicode.GetBytes(HardwareId + "\0\0");
        if (!SetupDiSetDeviceRegistryProperty(set, ref info, HardwareIdProperty, ids, (uint)ids.Length)) throw new InvalidOperationException("SetupDiSetDeviceRegistryProperty " + Marshal.GetLastWin32Error());
        if (!SetupDiCallClassInstaller(RegisterDevice, set, ref info)) throw new InvalidOperationException("DIF_REGISTERDEVICE " + Marshal.GetLastWin32Error());
      } finally { SetupDiDestroyDeviceInfoList(set); }
    }
    // Driver no aparelho (o de quem já tinha o driver funcionando fica).
    uint device = FindDevice();
    uint status = 0, problem = 0;
    bool working = device != 0 && CM_Get_DevNode_Status(out status, out problem, device, 0) == 0 && (status & Started) != 0 && (status & HasProblem) == 0;
    if (!working) {
      if (!UpdateDriverForPlugAndPlayDevices(IntPtr.Zero, HardwareId, inf, ForceInstall, out reboot)) {
        int error = Marshal.GetLastWin32Error();
        throw new InvalidOperationException(error == unchecked((int)0x800B0109) || error == unchecked((int)0xE0000247) ? "O Windows não aceitou a assinatura do driver." : error == 1223 ? "Instalação cancelada." : "O Windows não instalou o driver (" + error + ").");
      }
    }
    r["reboot"] = reboot;
    // Espera a tela aparecer e desliga da área de trabalho (só liga ao transmitir). O Windows liga
    // a tela nova sozinho um instante depois de ela aparecer: desliga toda vez que ele ligar, até
    // ficar 4 s quieto.
    DisplayDevice? source = null;
    for (int i = 0; i < 100 && !(source = FindSource()).HasValue; i++) Thread.Sleep(100);
    r["ready"] = source.HasValue;
    if (source.HasValue) {
      Stopwatch watch = Stopwatch.StartNew();
      long quietSince = 0; int detaches = 0;
      while (watch.ElapsedMilliseconds < 12000) {
        DisplayDevice? seen = FindSource();
        bool on = seen.HasValue && (seen.Value.state & Attached) != 0 && (seen.Value.state & Primary) == 0;
        if (on) {
          try { Off(); detaches++; } catch (Exception error) { r["detachError"] = error.Message; break; }
          quietSince = watch.ElapsedMilliseconds;
        } else if (watch.ElapsedMilliseconds - quietSince >= 4000) break;
        Thread.Sleep(150);
      }
      r["detaches"] = detaches;
    }
    Dictionary<string, object> now = Status();
    foreach (KeyValuePair<string, object> pair in now) if (pair.Key != "ok") r[pair.Key] = pair.Value;
    r["ok"] = source.HasValue || reboot;
    if (!source.HasValue && !reboot) r["error"] = "O driver foi instalado, mas a tela não apareceu.";
    return r;
  }

  internal static Dictionary<string, object> Uninstall() {
    try { Off(); } catch { }
    Guid cls = DisplayClass;
    IntPtr set = SetupDiGetClassDevs(ref cls, IntPtr.Zero, IntPtr.Zero, PresentOnly);
    int removed = 0;
    if (set != new IntPtr(-1)) {
      try {
        DevInfo info = new DevInfo { size = (uint)Marshal.SizeOf(typeof(DevInfo)) };
        for (uint i = 0; SetupDiEnumDeviceInfo(set, i, ref info); i++)
          if (HasHardwareId(set, ref info) && SetupDiCallClassInstaller(RemoveDevice, set, ref info)) removed++;
      } finally { SetupDiDestroyDeviceInfoList(set); }
    }
    return new Dictionary<string, object> { { "ok", true }, { "removed", removed } };
  }

  // Reinstalar (pra erros que não dá pra ver daqui): remove o aparelho, espera sumir e instala de novo.
  internal static Dictionary<string, object> Reinstall(string folder) {
    foreach (string file in new[] { "MttVDD.inf", "MttVDD.dll", "mttvdd.cat" })
      if (!File.Exists(Path.Combine(folder, file))) throw new FileNotFoundException("Falta o arquivo do driver: " + file);
    Dictionary<string, object> removed = Uninstall();
    for (int i = 0; i < 50 && (FindDevice() != 0 || FindSource().HasValue); i++) Thread.Sleep(100);
    Dictionary<string, object> r = Install(folder);
    r["removed"] = removed["removed"];
    r["reinstalled"] = true;
    return r;
  }
}
