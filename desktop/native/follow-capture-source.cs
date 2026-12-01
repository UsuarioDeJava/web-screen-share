using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Threading;
using Windows.Graphics.Capture;

// Captura "Ativa": a tela onde está o mouse. É um codificador só, do começo ao fim. Quando o
// mouse passa pra outra tela (e fica nela um instante), a captura dela liga por baixo, e a
// troca só acontece quando a primeira imagem chega: quem assiste não vê tela preta nem a
// transmissão religando. As telas podem ter tamanhos diferentes. A imagem vai pro canto de
// cima de uma textura do tamanho da maior, e a conversão usa só a parte com imagem
// (CapturedInput.ContentWidth/Height), sem esticar.
internal sealed class FollowCaptureSource : ICaptureSource {
  [StructLayout(LayoutKind.Sequential)] private struct TextureDesc { public uint width, height, mips, arrays, format, samples, quality, usage, bind, cpu, misc; }
  [StructLayout(LayoutKind.Sequential)] private struct Box { public uint left, top, front, right, bottom, back; }
  [StructLayout(LayoutKind.Sequential)] internal struct Point { public int x, y; }
  [StructLayout(LayoutKind.Sequential)] internal struct Rect { public int left, top, right, bottom; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] private struct MonitorInfo {
    public int size; public Rect monitor, work; public uint flags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string device;
  }
  private delegate bool MonitorEnumProc(IntPtr monitor, IntPtr hdc, ref Rect rect, IntPtr data);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int TextureFn(IntPtr self, ref TextureDesc desc, IntPtr initial, out IntPtr texture);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate void ContextFn(IntPtr self, out IntPtr context);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate void CopyRegionFn(IntPtr self, IntPtr target, uint targetSub, uint x, uint y, uint z, IntPtr source, uint sourceSub, ref Box box);
  [DllImport("user32.dll")] private static extern bool GetCursorPos(out Point point);
  [DllImport("user32.dll")] private static extern IntPtr MonitorFromPoint(Point point, uint flags);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);
  [DllImport("user32.dll")] private static extern bool EnumDisplayMonitors(IntPtr hdc, IntPtr clip, MonitorEnumProc proc, IntPtr data);
  [DllImport("user32.dll")] private static extern bool SetProcessDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] private static extern bool SetProcessDPIAware();
  [DllImport("winmm.dll")] private static extern uint timeBeginPeriod(uint period);
  [DllImport("winmm.dll")] private static extern uint timeEndPeriod(uint period);
  private static T Slot<T>(IntPtr obj, int slot) where T : class {
    return (T)(object)Marshal.GetDelegateForFunctionPointer(Marshal.ReadIntPtr(Marshal.ReadIntPtr(obj), slot * IntPtr.Size), typeof(T));
  }
  private const uint MonitorDefaultToNearest = 2;
  private const long SettleMs = 120, PollMs = 40, PrimeTimeoutMs = 3000, RetryMs = 1000;

  // Coordenadas em pixels de verdade (sem a escala do Windows), como o app manda.
  internal static void UsePhysicalPixels() {
    try { if (!SetProcessDpiAwarenessContext(new IntPtr(-4))) SetProcessDPIAware(); } catch (EntryPointNotFoundException) { SetProcessDPIAware(); }
  }

  // As telas agora: o tamanho da textura (a maior largura e a maior altura) e a tela de
  // referência pro tamanho da transmissão (a de maior área).
  internal sealed class Layout { internal uint CanvasWidth, CanvasHeight, ReferenceWidth, ReferenceHeight; internal int Monitors; }
  internal static Layout Measure() {
    Layout layout = new Layout();
    long area = 0;
    MonitorEnumProc each = delegate(IntPtr monitor, IntPtr hdc, ref Rect rect, IntPtr data) {
      uint w = (uint)Math.Max(0, rect.right - rect.left), h = (uint)Math.Max(0, rect.bottom - rect.top);
      layout.Monitors++;
      layout.CanvasWidth = Math.Max(layout.CanvasWidth, w); layout.CanvasHeight = Math.Max(layout.CanvasHeight, h);
      if ((long)w * h > area) { area = (long)w * h; layout.ReferenceWidth = w; layout.ReferenceHeight = h; }
      return true;
    };
    EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, each, IntPtr.Zero);
    GC.KeepAlive(each);
    if (layout.Monitors == 0 || layout.CanvasWidth < 64 || layout.CanvasHeight < 64) throw new HookException("window", "Nenhuma tela encontrada.");
    if (layout.CanvasWidth > 7680 || layout.CanvasHeight > 4320) throw new HookException("wgc", "Telas grandes demais pra captura Ativa (" + layout.CanvasWidth + "x" + layout.CanvasHeight + ").");
    return layout;
  }

  internal static Rect MonitorRect(IntPtr monitor) {
    MonitorInfo info = new MonitorInfo(); info.size = Marshal.SizeOf(typeof(MonitorInfo));
    if (!GetMonitorInfo(monitor, ref info)) return new Rect();
    return info.monitor;
  }

  // Avisos pro app (uma linha de JSON no stderr): pra onde a transmissão foi.
  internal static Action<string> Announce;

  private readonly IntPtr device;
  private IntPtr context;
  private readonly IntPtr[] slots = new IntPtr[3];
  private readonly bool[] busy = new bool[3];
  private readonly object gate = new object();
  private readonly AutoResetEvent tick = new AutoResetEvent(false);
  private readonly Thread timer;
  private volatile bool running = true;
  private readonly uint canvasWidth, canvasHeight;
  private readonly int fps;
  private WgcCaptureSource active, pending;
  private IntPtr activeMonitor, pendingMonitor, wantMonitor;
  private Rect activeRect;
  private bool activeLost, needsRestart;
  private string restartReason;
  private long wantSince, lastPoll = -1000, pendingSince, lastTicks, holdUntil;
  private int switches, failures, timeouts, skippedBusy, copied, recreated;
  private double lastSwitchMs = -1;
  private string lastError;
  private readonly Stopwatch clock = Stopwatch.StartNew();
  public WaitHandle Ready { get { return tick; } }
  internal int Switches { get { lock (gate) return switches; } }
  internal Rect ActiveRect { get { lock (gate) return activeRect; } }
  internal uint CanvasWidth { get { return canvasWidth; } }
  internal uint CanvasHeight { get { return canvasHeight; } }

  // x, y: onde começar (o mouse, em pixels de verdade). canvas: o tamanho da textura (Measure).
  internal FollowCaptureSource(IntPtr device, int x, int y, int fps, uint canvasWidth, uint canvasHeight) {
    this.device = device; this.fps = fps; this.canvasWidth = canvasWidth; this.canvasHeight = canvasHeight;
    try {
      Slot<ContextFn>(device, 40)(device, out context);
      TextureDesc desc = new TextureDesc { width = canvasWidth, height = canvasHeight, mips = 1, arrays = 1, format = WgcCaptureSource.Format, samples = 1, usage = 0, bind = 8 | 32 };
      for (int i = 0; i < slots.Length; i++) {
        int hr = Slot<TextureFn>(device, 5)(device, ref desc, IntPtr.Zero, out slots[i]);
        if (hr < 0) throw new HookException("texture", "Não deu pra criar a textura da captura Ativa (" + hr.ToString("x8") + ").");
      }
      Point start = new Point { x = x, y = y };
      IntPtr monitor = MonitorFromPoint(start, MonitorDefaultToNearest);
      active = Open(monitor);
      activeMonitor = monitor;
      activeRect = MonitorRect(monitor);
      Tell("start");
    } catch { Dispose(); throw; }
    timeBeginPeriod(1);
    double interval = 1000.0 / Math.Max(1, fps);
    timer = new Thread(delegate() {
      Stopwatch t = Stopwatch.StartNew();
      double next = interval;
      while (running) {
        double wait = next - t.Elapsed.TotalMilliseconds;
        if (wait > 1.5) Thread.Sleep((int)(wait - 0.5));
        else if (wait > 0) Thread.SpinWait(200);
        else { tick.Set(); next += interval; if (t.Elapsed.TotalMilliseconds - next > interval * 4) next = t.Elapsed.TotalMilliseconds + interval; }
      }
    });
    timer.IsBackground = true;
    timer.Priority = ThreadPriority.AboveNormal;
    timer.Start();
  }

  private WgcCaptureSource Open(IntPtr monitor) {
    WgcCaptureSource source = new WgcCaptureSource(device, WgcCaptureSource.ForMonitor(monitor), fps, false);
    // Tela maior que a textura (uma tela ligada depois, ou resolução maior): religa com o
    // tamanho novo (o app reinicia a captura; é raro).
    if (source.Width > canvasWidth || source.Height > canvasHeight) {
      uint w = source.Width, h = source.Height;
      source.Dispose();
      throw new HookException("resized", "Tela maior que a da captura Ativa (" + w + "x" + h + ").");
    }
    return source;
  }

  private void Tell(string why) {
    Action<string> announce = Announce;
    if (announce == null) return;
    Rect r = activeRect;
    announce("{\"event\":\"monitor\",\"why\":\"" + why + "\",\"left\":" + r.left.ToString(CultureInfo.InvariantCulture) + ",\"top\":" + r.top.ToString(CultureInfo.InvariantCulture)
      + ",\"right\":" + r.right.ToString(CultureInfo.InvariantCulture) + ",\"bottom\":" + r.bottom.ToString(CultureInfo.InvariantCulture) + "}");
  }

  private void DropPending() {
    if (pending == null) return;
    WgcCaptureSource held = pending;
    pending = null; pendingMonitor = IntPtr.Zero;
    try { held.Stop(); held.Dispose(); } catch { }
  }

  // De tempos em tempos: em que tela está o mouse? Outra (por um instante) liga a captura
  // dela por baixo; com a primeira imagem, troca.
  private void Follow() {
    long now = clock.ElapsedMilliseconds;
    if (now - lastPoll < PollMs) return;
    lastPoll = now;
    if (now < holdUntil) return;
    Point p;
    if (!GetCursorPos(out p)) return;
    IntPtr monitor = MonitorFromPoint(p, MonitorDefaultToNearest);
    if (monitor == IntPtr.Zero) return;
    if (monitor == activeMonitor && !activeLost) { wantMonitor = IntPtr.Zero; DropPending(); return; }
    if (monitor != wantMonitor) { wantMonitor = monitor; wantSince = now; }
    if (!activeLost && now - wantSince < SettleMs) return;
    if (pending == null || pendingMonitor != monitor) {
      DropPending();
      try { pending = Open(monitor); pendingMonitor = monitor; pendingSince = now; }
      catch (HookException error) {
        if (error.Stage == "resized") { needsRestart = true; restartReason = error.Message; return; }
        failures++; lastError = error.Message; holdUntil = now + RetryMs; return;
      } catch (Exception error) { failures++; lastError = error.Message; holdUntil = now + RetryMs; return; }
    }
    if (pending.Primed()) {
      WgcCaptureSource old = active;
      lock (gate) {
        active = pending; activeMonitor = pendingMonitor; activeRect = MonitorRect(activeMonitor);
        pending = null; pendingMonitor = IntPtr.Zero; switches++; activeLost = false;
        lastSwitchMs = now - wantSince;
      }
      wantMonitor = IntPtr.Zero;
      try { old.Stop(); old.Dispose(); } catch { }
      Tell("switch");
    } else if (now - pendingSince > PrimeTimeoutMs) {
      timeouts++; lastError = "A tela nova não mandou imagem.";
      DropPending(); holdUntil = now + RetryMs;
    }
  }

  public MftTextureEncodeProbe.CapturedInput TakeLatest() {
    Follow();
    WgcCaptureSource source = active;
    MftTextureEncodeProbe.CapturedInput inner = source.TakeLatest();
    if (inner == null) return null;
    int slot = -1;
    try {
      lock (gate) {
        for (int i = 0; i < slots.Length; i++) if (!busy[i]) { slot = i; break; }
        if (slot < 0) { skippedBusy++; return null; }
        busy[slot] = true;
      }
      uint w = Math.Min(source.Width, canvasWidth), h = Math.Min(source.Height, canvasHeight);
      Box box = new Box { left = 0, top = 0, front = 0, right = w, bottom = h, back = 1 };
      try { Slot<CopyRegionFn>(context, 46)(context, slots[slot], 0, 0, 0, 0, inner.Texture, 0, ref box); }
      catch { lock (gate) busy[slot] = false; throw; }
      copied++;
      long ticks = Math.Max(inner.SourceTicks, lastTicks + 1);
      lastTicks = ticks;
      int owned = slot;
      return new MftTextureEncodeProbe.CapturedInput(slots[slot], ticks, inner.ArrivalTimestamp, delegate { lock (gate) busy[owned] = false; }, w, h);
    } finally { inner.Dispose(); }
  }

  public void CheckSource() {
    if (needsRestart) throw new HookException("resized", restartReason ?? "Mudou o tamanho da tela.");
    try { active.CheckSource(); }
    catch (HookException error) {
      if (error.Stage == "exit") {
        // A tela saiu (desligou, ou o monitor virtual foi desligado): continua com a última
        // imagem e vai pra tela onde o mouse estiver.
        activeLost = true; holdUntil = 0;
      } else if (error.Stage == "resized") {
        // Mudou a resolução da tela atual: liga de novo nela, no tamanho novo.
        WgcCaptureSource next;
        try { next = Open(activeMonitor); }
        catch (HookException again) { if (again.Stage == "resized") throw; activeLost = true; return; }
        WgcCaptureSource old = active;
        lock (gate) { active = next; activeRect = MonitorRect(activeMonitor); recreated++; }
        try { old.Stop(); old.Dispose(); } catch { }
        Tell("resized");
      } else throw;
    }
  }

  public void Stop() {
    running = false;
    try { tick.Set(); } catch { }
    WgcCaptureSource a = active, p = pending;
    if (a != null) a.Stop();
    if (p != null) p.Stop();
  }

  public Dictionary<string, object> Snapshot() {
    Dictionary<string, object> r = new Dictionary<string, object>();
    lock (gate) {
      r["mode"] = "follow"; r["canvasWidth"] = canvasWidth; r["canvasHeight"] = canvasHeight;
      r["switches"] = switches; r["failures"] = failures; r["timeouts"] = timeouts; r["recreated"] = recreated;
      r["copiedFrames"] = copied; r["skippedBusy"] = skippedBusy; r["lastSwitchMs"] = lastSwitchMs;
      r["active"] = new Dictionary<string, object> { { "left", activeRect.left }, { "top", activeRect.top }, { "right", activeRect.right }, { "bottom", activeRect.bottom } };
      if (lastError != null) r["lastError"] = lastError;
      if (active != null) r["capture"] = active.Snapshot();
    }
    return r;
  }

  public void Dispose() {
    running = false;
    try { tick.Set(); } catch { }
    if (timer != null) { timer.Join(500); timeEndPeriod(1); }
    DropPending();
    if (active != null) { try { active.Stop(); active.Dispose(); } catch { } active = null; }
    for (int i = 0; i < slots.Length; i++) if (slots[i] != IntPtr.Zero) { Marshal.Release(slots[i]); slots[i] = IntPtr.Zero; }
    if (context != IntPtr.Zero) { Marshal.Release(context); context = IntPtr.Zero; }
  }
}
