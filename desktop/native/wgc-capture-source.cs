using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.WindowsRuntime;
using System.Threading;
using Windows.Foundation;
using Windows.Graphics;
using Windows.Graphics.Capture;
using Windows.Graphics.DirectX;
using Windows.Graphics.DirectX.Direct3D11;

// O que o codificador recebe da captura (jogo pelo gancho do OBS, tela ou janela pela WGC).
internal interface ICaptureSource : IDisposable {
  MftTextureEncodeProbe.CapturedInput TakeLatest();
  void CheckSource();
  void Stop();
  WaitHandle Ready { get; }
  Dictionary<string, object> Snapshot();
}

// Tela ou janela pela Windows Graphics Capture (o "Windows 10 (1903 e superior)" do OBS). A
// imagem fica na placa: cada quadro novo é copiado pra uma textura do tamanho do começo
// ("atual") e, no ritmo da transmissão, pra uma das 3 que vão pro codificador. Tela parada
// continua mandando a última imagem (quem entra depois recebe quadro-chave).
// Janela que muda de tamanho: segue com a parte que cabe e, quando o tamanho novo para por
// 1 s, pede pra religar no tamanho novo (HookException "resized").
internal sealed class WgcCaptureSource : ICaptureSource {
  [StructLayout(LayoutKind.Sequential)] private struct TextureDesc { public uint width, height, mips, arrays, format, samples, quality, usage, bind, cpu, misc; }
  [StructLayout(LayoutKind.Sequential)] private struct Box { public uint left, top, front, right, bottom, back; }
  [StructLayout(LayoutKind.Sequential)] private struct Point { public int x, y; }
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int TextureFn(IntPtr self, ref TextureDesc desc, IntPtr initial, out IntPtr texture);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int TargetFn(IntPtr self, IntPtr resource, IntPtr desc, out IntPtr view);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate void ContextFn(IntPtr self, out IntPtr context);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate void DescFn(IntPtr self, out TextureDesc desc);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate void CopyFn(IntPtr self, IntPtr target, IntPtr source);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate void CopyRegionFn(IntPtr self, IntPtr target, uint targetSub, uint x, uint y, uint z, IntPtr source, uint sourceSub, ref Box box);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate void ClearFn(IntPtr self, IntPtr view, float[] color);
  [DllImport("user32.dll")] private static extern IntPtr MonitorFromPoint(Point point, uint flags);
  [DllImport("user32.dll")] private static extern bool IsWindow(IntPtr window);
  [DllImport("winmm.dll")] private static extern uint timeBeginPeriod(uint period);
  [DllImport("winmm.dll")] private static extern uint timeEndPeriod(uint period);
  private static T Slot<T>(IntPtr obj, int slot) where T : class {
    return (T)(object)Marshal.GetDelegateForFunctionPointer(Marshal.ReadIntPtr(Marshal.ReadIntPtr(obj), slot * IntPtr.Size), typeof(T));
  }
  private static readonly Guid Texture2DIid = new Guid("6f15aaf2-d208-4e89-9ab4-489535d34f9c");
  private static readonly float[] Black = { 0f, 0f, 0f, 1f };
  internal const uint Format = 87; // BGRA

  // O item da WGC: janela (hwnd) ou tela (o monitor no ponto, em pixels de verdade).
  internal static GraphicsCaptureItem Item(IntPtr window, int x, int y) {
    if (!GraphicsCaptureSession.IsSupported()) throw new HookException("wgc", "Este Windows não tem a captura de tela nova (Windows 10 1903 ou mais novo).");
    object factory = WindowsRuntimeMarshal.GetActivationFactory(typeof(GraphicsCaptureItem));
    Guid iid = new Guid("79c3f95b-31f7-4ec2-a464-632ef5d30760");
    IntPtr pointer; int hr;
    if (window != IntPtr.Zero) {
      if (!IsWindow(window)) throw new HookException("window", "A janela fechou.");
      hr = ((WgcEncodeProbe.ItemInterop)factory).CreateForWindow(window, ref iid, out pointer);
    } else {
      IntPtr monitor = MonitorFromPoint(new Point { x = x, y = y }, 2);
      if (monitor == IntPtr.Zero) throw new HookException("window", "A tela não foi encontrada.");
      hr = ((WgcEncodeProbe.ItemInterop)factory).CreateForMonitor(monitor, ref iid, out pointer);
    }
    if (hr < 0) throw new HookException("wgc", "A captura não aceitou essa " + (window != IntPtr.Zero ? "janela" : "tela") + " (" + hr.ToString("x8") + ").");
    try { return (GraphicsCaptureItem)Marshal.GetObjectForIUnknown(pointer); } finally { Marshal.Release(pointer); }
  }

  // O item de um monitor já conhecido (a captura "Ativa" troca de monitor pelo identificador).
  internal static GraphicsCaptureItem ForMonitor(IntPtr monitor) {
    if (!GraphicsCaptureSession.IsSupported()) throw new HookException("wgc", "Este Windows não tem a captura de tela nova (Windows 10 1903 ou mais novo).");
    if (monitor == IntPtr.Zero) throw new HookException("window", "A tela não foi encontrada.");
    object factory = WindowsRuntimeMarshal.GetActivationFactory(typeof(GraphicsCaptureItem));
    Guid iid = new Guid("79c3f95b-31f7-4ec2-a464-632ef5d30760");
    IntPtr pointer;
    int hr = ((WgcEncodeProbe.ItemInterop)factory).CreateForMonitor(monitor, ref iid, out pointer);
    if (hr < 0) throw new HookException("wgc", "A captura não aceitou essa tela (" + hr.ToString("x8") + ").");
    try { return (GraphicsCaptureItem)Marshal.GetObjectForIUnknown(pointer); } finally { Marshal.Release(pointer); }
  }

  private readonly IntPtr device;
  private IntPtr context, current, currentView;
  private readonly IntPtr[] slots = new IntPtr[3];
  private readonly bool[] busy = new bool[3];
  private readonly object gate = new object();
  private readonly AutoResetEvent tick = new AutoResetEvent(false);
  private readonly Thread timer;
  private volatile bool running = true;
  private readonly uint width, height;
  private GraphicsCaptureItem item;
  private IDirect3DDevice wrapped;
  private Direct3D11CaptureFramePool pool;
  private GraphicsCaptureSession session;
  private Direct3D11CaptureFrame latest;
  private SizeInt32 poolSize;
  private TypedEventHandler<Direct3D11CaptureFramePool, object> onFrame;
  private TypedEventHandler<GraphicsCaptureItem, object> onClosed;
  private bool closed, hasContent, borderless, cursor;
  private Exception failure;
  private long lastTicks, otherSizeSince;
  private int received, replaced, copied, skippedBusy, recreated;
  private SizeInt32 otherSize;
  private readonly Stopwatch clock = Stopwatch.StartNew();
  public WaitHandle Ready { get { return tick; } }
  internal uint Width { get { return width; } }
  internal uint Height { get { return height; } }

  // ownClock falso: quem usa (a captura "Ativa") tem o próprio relógio e só pega as imagens.
  internal WgcCaptureSource(IntPtr device, GraphicsCaptureItem item, int fps) : this(device, item, fps, true) { }
  internal WgcCaptureSource(IntPtr device, GraphicsCaptureItem item, int fps, bool ownClock) {
    this.device = device;
    this.item = item;
    width = (uint)item.Size.Width; height = (uint)item.Size.Height;
    if (width < 64 || height < 64 || width > 7680 || height > 4320) throw new HookException("wgc", "Tamanho sem suporte (" + width + "x" + height + ").");
    try {
      Slot<ContextFn>(device, 40)(device, out context);
      TextureDesc desc = new TextureDesc { width = width, height = height, mips = 1, arrays = 1, format = Format, samples = 1, usage = 0, bind = 8 | 32 };
      int hr = Slot<TextureFn>(device, 5)(device, ref desc, IntPtr.Zero, out current);
      if (hr < 0) throw new HookException("texture", "Não deu pra criar a textura da captura (" + hr.ToString("x8") + ").");
      hr = Slot<TargetFn>(device, 9)(device, current, IntPtr.Zero, out currentView);
      if (hr < 0) throw new HookException("texture", "Não deu pra preparar a textura da captura (" + hr.ToString("x8") + ").");
      Slot<ClearFn>(context, 50)(context, currentView, Black);
      for (int i = 0; i < slots.Length; i++) {
        hr = Slot<TextureFn>(device, 5)(device, ref desc, IntPtr.Zero, out slots[i]);
        if (hr < 0) throw new HookException("texture", "Não deu pra criar a textura de cópia (" + hr.ToString("x8") + ").");
      }
      wrapped = WgcEncodeProbe.WrapDevice(device);
      poolSize = item.Size;
      pool = Direct3D11CaptureFramePool.CreateFreeThreaded(wrapped, DirectXPixelFormat.B8G8R8A8UIntNormalized, 2, poolSize);
      session = pool.CreateCaptureSession(item);
      // Cursor na imagem (o app deixa o cursor transparente quando alguém controla). Sem a borda
      // amarela onde o Windows deixa (11); no 10 ela fica.
      try { session.IsCursorCaptureEnabled = true; cursor = true; } catch (Exception) { }
      try { session.IsBorderRequired = false; borderless = true; } catch (Exception) { }
      onClosed = delegate { lock (gate) { closed = true; } tick.Set(); };
      item.Closed += onClosed;
      onFrame = delegate(Direct3D11CaptureFramePool sender, object unused) {
        try {
          lock (gate) {
            if (!running) return;
            Direct3D11CaptureFrame frame = sender.TryGetNextFrame();
            if (frame == null) return;
            received++;
            SizeInt32 size = frame.ContentSize;
            // Tamanho mudou: o pool passa a ter o tamanho novo (a imagem não estica).
            if (size.Width > 0 && size.Height > 0 && (size.Width != poolSize.Width || size.Height != poolSize.Height)) {
              poolSize = size; recreated++;
              sender.Recreate(wrapped, DirectXPixelFormat.B8G8R8A8UIntNormalized, 2, size);
            }
            if (latest != null) { latest.Dispose(); replaced++; }
            latest = frame;
          }
        } catch (Exception error) { lock (gate) { failure = error; } }
      };
      pool.FrameArrived += onFrame;
      session.StartCapture();
    } catch { Dispose(); throw; }
    if (!ownClock) return;
    // O relógio da transmissão: um tique por quadro (como na captura de jogo).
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

  // Quadro novo da WGC vai pra textura "atual" (a parte que cabe; o resto fica preto).
  private void Absorb() {
    Direct3D11CaptureFrame frame;
    lock (gate) { frame = latest; latest = null; }
    if (frame == null) return;
    IntPtr texture = IntPtr.Zero;
    try {
      Guid iid = Texture2DIid;
      Marshal.ThrowExceptionForHR(((WgcEncodeProbe.SurfaceAccess)frame.Surface).GetInterface(ref iid, out texture));
      TextureDesc desc;
      Slot<DescFn>(texture, 10)(texture, out desc);
      uint w = Math.Min(Math.Min((uint)Math.Max(0, frame.ContentSize.Width), desc.width), width);
      uint h = Math.Min(Math.Min((uint)Math.Max(0, frame.ContentSize.Height), desc.height), height);
      if (w == 0 || h == 0) return;
      if (w < width || h < height) Slot<ClearFn>(context, 50)(context, currentView, Black);
      Box box = new Box { left = 0, top = 0, front = 0, right = w, bottom = h, back = 1 };
      Slot<CopyRegionFn>(context, 46)(context, current, 0, 0, 0, 0, texture, 0, ref box);
      hasContent = true;
      // Outro tamanho por 1 s seguido: religa no tamanho novo.
      if (frame.ContentSize.Width != (int)width || frame.ContentSize.Height != (int)height) {
        if (otherSize.Width != frame.ContentSize.Width || otherSize.Height != frame.ContentSize.Height) { otherSize = frame.ContentSize; otherSizeSince = clock.ElapsedMilliseconds; }
      } else otherSize = new SizeInt32();
    } finally {
      if (texture != IntPtr.Zero) Marshal.Release(texture);
      frame.Dispose();
    }
  }

  public MftTextureEncodeProbe.CapturedInput TakeLatest() {
    Absorb();
    if (!hasContent) return null;
    int slot = -1;
    lock (gate) {
      for (int i = 0; i < slots.Length; i++) if (!busy[i]) { slot = i; break; }
      if (slot < 0) { skippedBusy++; return null; }
      busy[slot] = true;
    }
    try { Slot<CopyFn>(context, 47)(context, slots[slot], current); }
    catch { lock (gate) busy[slot] = false; throw; }
    copied++;
    long ticks = (long)(Stopwatch.GetTimestamp() * (10000000.0 / Stopwatch.Frequency));
    if (ticks <= lastTicks) ticks = lastTicks + 1;
    lastTicks = ticks;
    int owned = slot;
    return new MftTextureEncodeProbe.CapturedInput(slots[slot], ticks, Stopwatch.GetTimestamp(), delegate { lock (gate) busy[owned] = false; });
  }

  public void CheckSource() {
    Exception error;
    bool gone;
    lock (gate) { error = failure; gone = closed; }
    if (error != null) throw new HookException("wgc", "A captura falhou: " + error.Message);
    if (gone) throw new HookException("exit", "A " + "janela fechou.");
    if (otherSize.Width > 0 && clock.ElapsedMilliseconds - otherSizeSince >= 1000)
      throw new HookException("resized", "Mudou de tamanho (" + otherSize.Width + "x" + otherSize.Height + ").");
  }

  // Pra teste (--probe): espera o primeiro quadro.
  internal bool WaitForContent(int milliseconds) {
    Stopwatch wait = Stopwatch.StartNew();
    while (wait.ElapsedMilliseconds < milliseconds) {
      Absorb();
      if (hasContent) return true;
      Thread.Sleep(15);
    }
    return false;
  }
  internal IntPtr CurrentTexture { get { return current; } }
  // Já chegou imagem? (puxa o quadro novo, se tiver; não bloqueia).
  internal bool Primed() { Absorb(); return hasContent; }
  internal int ReceivedFrames { get { lock (gate) return received; } }

  public void Stop() {
    running = false;
    try { tick.Set(); } catch { }
    if (session != null) { try { session.Dispose(); } catch { } session = null; }
  }

  public Dictionary<string, object> Snapshot() {
    Dictionary<string, object> r = new Dictionary<string, object>();
    lock (gate) {
      r["width"] = width; r["height"] = height; r["receivedFrames"] = received; r["replacedFrames"] = replaced;
      r["copiedFrames"] = copied; r["skippedBusy"] = skippedBusy; r["poolRecreated"] = recreated;
      r["borderless"] = borderless; r["cursor"] = cursor; r["closed"] = closed;
    }
    return r;
  }

  public void Dispose() {
    running = false;
    try { tick.Set(); } catch { }
    if (timer != null) { timer.Join(500); timeEndPeriod(1); }
    if (session != null) { try { session.Dispose(); } catch { } session = null; }
    if (pool != null) { try { if (onFrame != null) pool.FrameArrived -= onFrame; pool.Dispose(); } catch { } pool = null; }
    if (item != null && onClosed != null) { try { item.Closed -= onClosed; } catch { } }
    lock (gate) { if (latest != null) { latest.Dispose(); latest = null; } }
    if (wrapped != null) { try { wrapped.Dispose(); } catch { } wrapped = null; }
    for (int i = 0; i < slots.Length; i++) if (slots[i] != IntPtr.Zero) { Marshal.Release(slots[i]); slots[i] = IntPtr.Zero; }
    if (currentView != IntPtr.Zero) { Marshal.Release(currentView); currentView = IntPtr.Zero; }
    if (current != IntPtr.Zero) { Marshal.Release(current); current = IntPtr.Zero; }
    if (context != IntPtr.Zero) { Marshal.Release(context); context = IntPtr.Zero; }
  }
}
