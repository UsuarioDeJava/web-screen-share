using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Threading;

// Captura de jogo com o gancho do OBS Studio (graphics-hook, assinado pelo OBS). O gancho
// roda dentro do jogo e copia cada quadro numa textura compartilhada da placa de vídeo;
// esta classe é o lado de fora, o mesmo que o OBS faz em plugins/win-capture/
// game-capture.c (versão 32.2.2, gancho 1.8):
//   trava "estou vivo" -> injeta pelo inject-helper -> espera a ficha (hook_info) ->
//   escreve os endereços das funções gráficas -> sinal "inicializar" -> espera "pronto" ->
//   abre a textura (ou, em outra placa, a cópia pela memória).
// Os arquivos do OBS vão sem nenhuma alteração: a assinatura deles é o que os anti-cheats
// liberam. Nunca usar um gancho próprio.
internal sealed class ObsGameHook : IDisposable {
  // graphics-hook-info.h (OBS 32.2.2): struct hook_info, pack(8), 648 bytes.
  internal const int HookInfoSize = 648;
  private const int OffVerMajor = 0, OffVerMinor = 4, OffType = 8, OffWindow = 12, OffFormat = 16, OffCx = 20, OffCy = 24,
    OffPitch = 36, OffMapId = 40, OffMapSize = 44, OffFlip = 48, OffFrameInterval = 56, OffUseScale = 64, OffForceShmem = 65,
    OffCaptureOverlay = 66, OffAllowSrgb = 67, OffOffsets = 68;
  internal const int HookVersionMajor = 1;
  internal const uint CaptureMemory = 0, CaptureTexture = 1;

  [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
  [DllImport("user32.dll")] private static extern bool IsWindow(IntPtr window);
  [DllImport("user32.dll")] private static extern bool IsHungAppWindow(IntPtr window);
  [DllImport("user32.dll")] private static extern IntPtr GetAncestor(IntPtr window, uint flags);
  [DllImport("user32.dll", SetLastError = true)] private static extern bool IsImmersiveProcess(IntPtr process);
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] private static extern IntPtr CreateMutexW(IntPtr attributes, bool owner, string name);
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] private static extern IntPtr OpenMutexW(uint access, bool inherit, string name);
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] private static extern IntPtr OpenEventW(uint access, bool inherit, string name);
  [DllImport("kernel32.dll", SetLastError = true)] private static extern bool SetEvent(IntPtr handle);
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] private static extern IntPtr OpenFileMappingW(uint access, bool inherit, string name);
  [DllImport("kernel32.dll", SetLastError = true)] private static extern IntPtr MapViewOfFile(IntPtr map, uint access, uint high, uint low, UIntPtr size);
  [DllImport("kernel32.dll")] private static extern bool UnmapViewOfFile(IntPtr view);
  [DllImport("kernel32.dll")] private static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll")] private static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);
  [DllImport("kernel32.dll")] private static extern bool ReleaseMutex(IntPtr handle);
  [DllImport("kernel32.dll", SetLastError = true)] private static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll", SetLastError = true)] private static extern bool IsWow64Process(IntPtr process, out bool wow64);
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] private static extern bool QueryFullProcessImageNameW(IntPtr process, uint flags, StringBuilder name, ref uint size);
  [DllImport("kernel32.dll")] private static extern IntPtr GetCurrentProcess();
  [DllImport("advapi32.dll", SetLastError = true)] private static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
  [DllImport("advapi32.dll", SetLastError = true)] private static extern bool GetTokenInformation(IntPtr token, int cls, out uint value, uint size, out uint returned);

  private const uint SYNCHRONIZE = 0x00100000, EVENT_MODIFY_STATE = 0x0002, FILE_MAP_ALL = 0x000F001F, FILE_MAP_RW = 0x0006,
    PROCESS_QUERY_LIMITED = 0x1000, WAIT_OBJECT_0 = 0, WAIT_ABANDONED = 0x80;

  // Os endereços que o gancho usa pra achar Present nas tabelas do D3D9/DXGI. O OBS
  // descobre rodando get-graphics-offsets32/64.exe uma vez; aqui também (uma vez por execução).
  private static readonly Dictionary<bool, byte[]> offsetCache = new Dictionary<bool, byte[]>();

  internal uint ProcessId { get; private set; }
  internal uint ThreadId { get; private set; }
  internal bool Is64Bit { get; private set; }
  internal string Executable { get; private set; }
  internal bool ExistingHook { get; private set; }
  internal uint Type { get; private set; }
  internal uint Format { get; private set; }
  internal uint Width { get; private set; }
  internal uint Height { get; private set; }
  internal uint Pitch { get; private set; }
  internal bool Flip { get; private set; }
  internal uint SharedHandle { get; private set; }
  internal int Reinitialized { get; private set; }
  internal readonly List<string> Steps = new List<string>();

  private readonly IntPtr window;
  private readonly string hookDirectory;
  private IntPtr process, keepalive, infoMap, info, restart, stop, init, ready, exit, dataMap, data;
  private readonly IntPtr[] textureMutexes = new IntPtr[2];
  private NamedPipeServerStream pipe;
  private Thread pipeThread;
  private readonly Queue<string> hookLog = new Queue<string>();
  private bool disposed;

  internal ObsGameHook(IntPtr window, string hookDirectory) {
    this.window = window;
    this.hookDirectory = hookDirectory;
  }

  // Religando uma transmissão que já estava no ar: com o jogo travado, espera ele voltar (até
  // HungMs) em vez de desistir do gancho.
  internal bool Patient;
  private const int HungMs = 120000;
  private bool Waiting(Stopwatch clock) { return Patient && clock.ElapsedMilliseconds < HungMs && IsHungAppWindow(window); }

  internal string[] HookLog { get { lock (hookLog) return hookLog.ToArray(); } }

  private void Step(string text) { lock (Steps) Steps.Add(text); }
  private static string Name(string prefix, uint pid) { return prefix + pid.ToString(CultureInfo.InvariantCulture); }

  // Liga no jogo da janela. timeout: até o primeiro "pronto" (o jogo precisa estar
  // desenhando quadros). forceMemory: a cópia pela memória (placa diferente da do app).
  internal void Connect(int fps, bool forceMemory, int timeoutMs) {
    Stopwatch clock = Stopwatch.StartNew();
    if (!IsWindow(window)) throw new HookException("window", "A janela do jogo fechou.");
    uint pid;
    uint tid = GetWindowThreadProcessId(window, out pid);
    if (tid == 0 || pid == 0) throw new HookException("window", "A janela do jogo fechou.");
    if (pid == (uint)Process.GetCurrentProcess().Id) throw new HookException("window", "Janela do próprio app.");
    ProcessId = pid; ThreadId = tid;

    process = OpenProcess(PROCESS_QUERY_LIMITED | SYNCHRONIZE, false, pid);
    if (process == IntPtr.Zero) throw new HookException("process", "Sem acesso ao processo do jogo (ele roda como administrador?).");
    bool wow;
    Is64Bit = IsWow64Process(process, out wow) && !wow;
    Executable = ImageName(process);
    Step("process " + Path.GetFileName(Executable) + (Is64Bit ? " x64" : " x86"));
    try { if (IsImmersiveProcess(process)) throw new HookException("uwp", "Jogo da Microsoft Store: a captura de jogo não pega."); } catch (EntryPointNotFoundException) { }
    string blocked = GameCompatibility.Blocked(hookDirectory, window, Executable);
    if (blocked != null) throw new HookException("blocked", blocked);

    // Trava "estou vivo": o gancho para sozinho se ela sumir (o app fechou ou caiu).
    keepalive = CreateMutexW(IntPtr.Zero, false, Name("CaptureHook_KeepAlive", pid));
    int keepError = Marshal.GetLastWin32Error();
    if (keepalive == IntPtr.Zero) throw new HookException("keepalive", "Não deu pra criar a trava do gancho (" + keepError + ").");
    if (keepError == 183) throw new HookException("busy", "Outro programa (o OBS?) já está capturando esse jogo.");
    StartPipe(pid);

    // Gancho já carregado (de uma captura anterior): só pede pra recomeçar.
    restart = OpenEventW(EVENT_MODIFY_STATE | SYNCHRONIZE, false, Name("CaptureHook_Restart", pid));
    ExistingHook = restart != IntPtr.Zero;
    if (!ExistingHook) Inject();
    else Step("existing hook");

    // A ficha e os sinais são criados pelo gancho quando ele carrega dentro do jogo.
    while (true) {
      infoMap = OpenFileMappingW(FILE_MAP_RW, false, Name("CaptureHook_HookInfo", pid));
      if (infoMap != IntPtr.Zero) break;
      CheckAlive();
      if (Waiting(clock)) timeoutMs = (int)Math.Max(timeoutMs, clock.ElapsedMilliseconds + RemapMs);
      if (clock.ElapsedMilliseconds > timeoutMs) throw new HookException("load", "O gancho não carregou no jogo (anti-cheat ou permissão).");
      Thread.Sleep(50);
    }
    info = MapViewOfFile(infoMap, FILE_MAP_ALL, 0, 0, new UIntPtr(HookInfoSize));
    if (info == IntPtr.Zero) throw new HookException("load", "Não deu pra ler a ficha do gancho (" + Marshal.GetLastWin32Error() + ").");
    if (restart == IntPtr.Zero) restart = OpenEvent("CaptureHook_Restart", pid);
    stop = OpenEvent("CaptureHook_Stop", pid);
    init = OpenEvent("CaptureHook_Initialize", pid);
    ready = OpenEvent("CaptureHook_HookReady", pid);
    exit = OpenEvent("CaptureHook_Exit", pid);
    textureMutexes[0] = OpenMutexW(SYNCHRONIZE, false, Name("CaptureHook_TextureMutex1", pid));
    textureMutexes[1] = OpenMutexW(SYNCHRONIZE, false, Name("CaptureHook_TextureMutex2", pid));

    // A ficha: endereços (do processo de 32 ou 64 bits), sem overlay de terceiros, sem
    // sRGB "sem tipo" (a textura vem no formato real), e o intervalo entre cópias: metade
    // do quadro, como o OBS quando não limita o FPS.
    byte[] offsets = GraphicsOffsets(Is64Bit, hookDirectory);
    Marshal.Copy(offsets, 0, info + OffOffsets, offsets.Length);
    Marshal.WriteByte(info, OffCaptureOverlay, 0);
    Marshal.WriteByte(info, OffForceShmem, (byte)(forceMemory ? 1 : 0));
    Marshal.WriteByte(info, OffUseScale, 0);
    Marshal.WriteByte(info, OffAllowSrgb, 0);
    Marshal.WriteInt64(info, OffFrameInterval, (long)(1000000000L / Math.Max(1, fps) / 2));
    SetEvent(init);
    if (ExistingHook) SetEvent(restart);
    Step("init signalled");

    // "Pronto": o gancho criou a textura (só acontece com o jogo desenhando). O jogo pode refazer a
    // tela logo ao abrir: a imagem do "pronto" já saiu e vem outra. Espera essa outra.
    HookException missing = null;
    while (true) {
      if (WaitForSingleObject(ready, 50) == WAIT_OBJECT_0 || missing != null) {
        try { OpenCapture(); return; }
        catch (HookException error) {
          if (error.Stage != "map") throw;
          if (missing == null) { Step("image gone, waiting"); timeoutMs = (int)Math.Max(timeoutMs, clock.ElapsedMilliseconds + RemapMs); }
          missing = error;
        }
      }
      CheckAlive();
      if (Waiting(clock)) timeoutMs = (int)Math.Max(timeoutMs, clock.ElapsedMilliseconds + RemapMs);
      if (clock.ElapsedMilliseconds > timeoutMs) throw missing ?? new HookException("ready", "O jogo não respondeu ao gancho (está minimizado, ou não usa DirectX/OpenGL?).");
    }
  }
  // Quanto espera por uma imagem nova quando a do "pronto" já não existe.
  private const int RemapMs = 4000;

  // Lê a ficha depois de um "pronto" e abre o mapa da textura (ou da cópia pela memória).
  private void OpenCapture() {
    uint major = (uint)Marshal.ReadInt32(info, OffVerMajor);
    if (major > HookVersionMajor) throw new HookException("version", "Versão do gancho mais nova que a do app (" + major + ").");
    Type = (uint)Marshal.ReadInt32(info, OffType);
    Format = (uint)Marshal.ReadInt32(info, OffFormat);
    Width = (uint)Marshal.ReadInt32(info, OffCx);
    Height = (uint)Marshal.ReadInt32(info, OffCy);
    Pitch = (uint)Marshal.ReadInt32(info, OffPitch);
    Flip = Marshal.ReadByte(info, OffFlip) != 0;
    uint hookWindow = (uint)Marshal.ReadInt32(info, OffWindow), mapId = (uint)Marshal.ReadInt32(info, OffMapId), mapSize = (uint)Marshal.ReadInt32(info, OffMapSize);
    if (Width < 2 || Height < 2 || Width > 16384 || Height > 16384 || mapSize == 0) throw new HookException("info", "Ficha do gancho inválida.");
    CloseData();
    // O nome usa a janela de cima do jogo; se não achar, a que o gancho anotou.
    IntPtr top = GetAncestor(window, 2);
    foreach (ulong candidate in new ulong[] { (ulong)top.ToInt64(), (ulong)window.ToInt64(), hookWindow }) {
      if (candidate == 0) continue;
      dataMap = OpenFileMappingW(FILE_MAP_RW, false, "CaptureHook_Texture_" + candidate.ToString(CultureInfo.InvariantCulture) + "_" + mapId.ToString(CultureInfo.InvariantCulture));
      if (dataMap != IntPtr.Zero) break;
    }
    if (dataMap == IntPtr.Zero) throw new HookException("map", "Não achou a imagem do gancho (" + Marshal.GetLastWin32Error() + ").");
    data = MapViewOfFile(dataMap, FILE_MAP_ALL, 0, 0, new UIntPtr(mapSize));
    if (data == IntPtr.Zero) throw new HookException("map", "Não deu pra ler a imagem do gancho.");
    SharedHandle = Type == CaptureTexture ? (uint)Marshal.ReadInt32(data, 0) : 0;
    Step((Type == CaptureTexture ? "texture " : "memory ") + Width + "x" + Height + " format " + Format);
  }

  // A cada quadro: o gancho refez a captura (mudou de tamanho, alt+tab em tela cheia)?
  // Devolve true se reabriu (tamanho/formato podem ter mudado).
  internal bool Poll() {
    CheckAlive();
    bool signalled = WaitForSingleObject(ready, 0) == WAIT_OBJECT_0;
    if (!signalled && remap == null) return false;
    try { OpenCapture(); }
    catch (HookException error) {
      // A imagem já saiu e vem outra: fica com a última até ela chegar.
      if (error.Stage != "map") throw;
      // Travou bem na hora de refazer a imagem: o prazo conta de quando ele voltar.
      if (remap == null || IsHungAppWindow(window)) remap = Stopwatch.StartNew();
      if (remap.ElapsedMilliseconds > RemapMs) throw;
      return false;
    }
    remap = null;
    Reinitialized++;
    return true;
  }
  private Stopwatch remap;

  private void CheckAlive() {
    if (process != IntPtr.Zero && WaitForSingleObject(process, 0) == WAIT_OBJECT_0) throw new HookException("exit", "O jogo fechou.");
    if (exit != IntPtr.Zero && WaitForSingleObject(exit, 0) == WAIT_OBJECT_0) throw new HookException("unhooked", "O gancho saiu do jogo.");
    if (!IsWindow(window)) throw new HookException("exit", "A janela do jogo fechou.");
  }

  // Cópia pela memória (outra placa de vídeo): o gancho alterna entre duas cópias, cada
  // uma com uma trava. Copia a mais recente pra buffer (linhas de Pitch bytes).
  internal bool ReadMemoryFrame(byte[] buffer) {
    if (Type != CaptureMemory || data == IntPtr.Zero) return false;
    int last = Marshal.ReadInt32(data, 0);
    if (last < 0 || last > 1) return false;
    for (int attempt = 0; attempt < 2; attempt++) {
      int index = attempt == 0 ? last : 1 - last;
      IntPtr mutex = textureMutexes[index];
      if (mutex == IntPtr.Zero) return false;
      uint waited = WaitForSingleObject(mutex, 0);
      if (waited != WAIT_OBJECT_0 && waited != WAIT_ABANDONED) continue;
      try {
        uint offset = (uint)Marshal.ReadInt32(data, index == 0 ? 4 : 8);
        long size = (long)Pitch * Height;
        if (size > buffer.Length) throw new HookException("memory", "Quadro maior que o esperado.");
        Marshal.Copy(data + (int)offset, buffer, 0, (int)size);
        return true;
      } finally { ReleaseMutex(mutex); }
    }
    return false;
  }

  private IntPtr OpenEvent(string name, uint pid) {
    IntPtr handle = OpenEventW(EVENT_MODIFY_STATE | SYNCHRONIZE, false, Name(name, pid));
    if (handle == IntPtr.Zero) throw new HookException("events", "Sinal do gancho indisponível: " + name + " (" + Marshal.GetLastWin32Error() + ").");
    return handle;
  }

  // inject-helper "<dll>" 1 <thread>: o modo "compatível com anti-cheat" do OBS (o padrão
  // dele), que carrega o gancho pela fila de mensagens da janela do jogo.
  private void Inject() {
    string helper = Path.Combine(hookDirectory, Is64Bit ? "inject-helper64.exe" : "inject-helper32.exe");
    string dll = Path.GetFullPath(Path.Combine(hookDirectory, Is64Bit ? "graphics-hook64.dll" : "graphics-hook32.dll"));
    if (!File.Exists(helper) || !File.Exists(dll)) throw new HookException("files", "Arquivos do gancho do OBS ausentes.");
    ProcessStartInfo start = new ProcessStartInfo(helper, "\"" + dll + "\" 1 " + ThreadId.ToString(CultureInfo.InvariantCulture));
    start.UseShellExecute = false; start.CreateNoWindow = true; start.WorkingDirectory = hookDirectory;
    using (Process helperProcess = Process.Start(start)) {
      if (!helperProcess.WaitForExit(10000)) { try { helperProcess.Kill(); } catch { } throw new HookException("inject", "O injetor do OBS não respondeu."); }
      int code = helperProcess.ExitCode;
      Step("inject exit " + code);
      if (code != 0) throw new HookException("inject", code == -2 ? "Sem permissão pra entrar no jogo (rode o app como administrador)." : "O injetor do OBS recusou (" + code + ").");
    }
  }

  private static string ImageName(IntPtr handle) {
    StringBuilder name = new StringBuilder(1024); uint size = (uint)name.Capacity;
    return QueryFullProcessImageNameW(handle, 0, name, ref size) ? name.ToString() : "";
  }

  internal static bool CurrentProcessElevated() {
    IntPtr token;
    if (!OpenProcessToken(GetCurrentProcess(), 0x0008, out token)) return false;
    try { uint elevated, returned; return GetTokenInformation(token, 20, out elevated, 4, out returned) && elevated != 0; }
    finally { CloseHandle(token); }
  }

  // get-graphics-offsetsNN.exe imprime um ini: [d3d8] present=0x..; [d3d9] ...; [dxgi] ...
  internal static byte[] GraphicsOffsets(bool is64, string directory) {
    lock (offsetCache) {
      byte[] cached;
      if (offsetCache.TryGetValue(is64, out cached)) return cached;
      string exe = Path.Combine(directory, is64 ? "get-graphics-offsets64.exe" : "get-graphics-offsets32.exe");
      if (!File.Exists(exe)) throw new HookException("files", "Arquivos do gancho do OBS ausentes.");
      ProcessStartInfo start = new ProcessStartInfo(exe);
      start.UseShellExecute = false; start.CreateNoWindow = true; start.RedirectStandardOutput = true; start.WorkingDirectory = directory;
      string text;
      using (Process p = Process.Start(start)) {
        text = p.StandardOutput.ReadToEnd();
        if (!p.WaitForExit(15000)) { try { p.Kill(); } catch { } throw new HookException("offsets", "get-graphics-offsets não respondeu."); }
      }
      byte[] result = ParseOffsets(text);
      offsetCache[is64] = result;
      return result;
    }
  }

  // struct graphics_offsets (76 bytes, uint32): d3d8{present} d3d9{present,present_ex,
  // present_swap,d3d9_clsoff,is_d3d9ex_clsoff} dxgi{present,resize,present1}
  // ddraw{8 x uint32} dxgi2{release} d3d12{execute_command_lists}
  internal static byte[] ParseOffsets(string text) {
    Dictionary<string, uint> values = new Dictionary<string, uint>();
    string section = "";
    foreach (string raw in text.Split('\n')) {
      string line = raw.Trim();
      if (line.StartsWith("[") && line.EndsWith("]")) { section = line.Substring(1, line.Length - 2).ToLowerInvariant(); continue; }
      int eq = line.IndexOf('=');
      if (eq <= 0) continue;
      string key = line.Substring(0, eq).Trim().ToLowerInvariant(), value = line.Substring(eq + 1).Trim();
      uint number;
      bool ok = value.StartsWith("0x", StringComparison.OrdinalIgnoreCase)
        ? UInt32.TryParse(value.Substring(2), NumberStyles.AllowHexSpecifier, CultureInfo.InvariantCulture, out number)
        : UInt32.TryParse(value, NumberStyles.Integer, CultureInfo.InvariantCulture, out number);
      if (ok) values[section + "." + key] = number;
    }
    string[] order = { "d3d8.present", "d3d9.present", "d3d9.present_ex", "d3d9.present_swap", "d3d9.d3d9_clsoff", "d3d9.is_d3d9ex_clsoff",
      "dxgi.present", "dxgi.resize", "dxgi.present1", "", "", "", "", "", "", "", "", "dxgi.release", "" };
    byte[] bytes = new byte[order.Length * 4];
    for (int i = 0; i < order.Length; i++) {
      uint v;
      if (order[i].Length > 0 && values.TryGetValue(order[i], out v)) Buffer.BlockCopy(BitConverter.GetBytes(v), 0, bytes, i * 4, 4);
    }
    if (bytes.Length != 76) throw new InvalidOperationException("graphics_offsets layout");
    return bytes;
  }

  // O gancho manda o log dele por este pipe (opcional; ajuda no diagnóstico).
  private void StartPipe(uint pid) {
    try {
      PipeSecurity security = new PipeSecurity();
      security.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.WorldSid, null), PipeAccessRights.ReadWrite, AccessControlType.Allow));
      security.AddAccessRule(new PipeAccessRule(new SecurityIdentifier("S-1-15-2-1"), PipeAccessRights.ReadWrite, AccessControlType.Allow));
      pipe = new NamedPipeServerStream(Name("CaptureHook_Pipe", pid), PipeDirection.In, 1, PipeTransmissionMode.Message, PipeOptions.Asynchronous, 4096, 4096, security);
      NamedPipeServerStream server = pipe;
      pipeThread = new Thread(delegate() {
        try {
          server.WaitForConnection();
          byte[] buffer = new byte[4096];
          while (true) {
            int read = server.Read(buffer, 0, buffer.Length);
            if (read <= 0) break;
            string line = Encoding.UTF8.GetString(buffer, 0, read).TrimEnd('\0', '\r', '\n');
            if (line.Length == 0) continue;
            lock (hookLog) { hookLog.Enqueue(line.Length > 300 ? line.Substring(0, 300) : line); while (hookLog.Count > 40) hookLog.Dequeue(); }
          }
        } catch { }
      });
      pipeThread.IsBackground = true;
      pipeThread.Start();
    } catch (Exception error) { Step("log pipe unavailable: " + error.GetType().Name); }
  }

  private void CloseData() {
    if (data != IntPtr.Zero) { UnmapViewOfFile(data); data = IntPtr.Zero; }
    if (dataMap != IntPtr.Zero) { CloseHandle(dataMap); dataMap = IntPtr.Zero; }
  }

  // Avisa o gancho pra parar e solta tudo (sem a trava, ele para em até 5 s mesmo assim).
  public void Dispose() {
    if (disposed) return;
    disposed = true;
    if (stop != IntPtr.Zero) SetEvent(stop);
    CloseData();
    if (info != IntPtr.Zero) { UnmapViewOfFile(info); info = IntPtr.Zero; }
    foreach (IntPtr handle in new IntPtr[] { restart, stop, init, ready, exit, infoMap, keepalive, process, textureMutexes[0], textureMutexes[1] })
      if (handle != IntPtr.Zero) CloseHandle(handle);
    restart = stop = init = ready = exit = infoMap = keepalive = process = IntPtr.Zero;
    textureMutexes[0] = textureMutexes[1] = IntPtr.Zero;
    if (pipe != null) { try { pipe.Dispose(); } catch { } pipe = null; }
  }
}

// Falha com a etapa (pra decidir o plano B e pro log): window, process, uwp, keepalive,
// busy, files, inject, load, events, ready, info, map, version, exit (o jogo ou a janela fechou),
// unhooked (o gancho saiu e o jogo continua), memory, offsets.
internal sealed class HookException : Exception {
  internal string Stage { get; private set; }
  internal HookException(string stage, string message) : base(message) { Stage = stage; }
}
