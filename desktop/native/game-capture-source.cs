using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

// Quadros do gancho do OBS pro codificador (MftTextureEncodeProbe.RunLive). A textura do
// jogo é escrita pelo próprio jogo a cada quadro, então a cada tique (no FPS da
// transmissão) ela é copiada pra uma das 3 texturas daqui, que vão pra conversão de cor
// (NV12) e pro codificador da placa. Outra placa de vídeo: a cópia vem pela memória e
// sobe com UpdateSubresource. Jogo em OpenGL (Minecraft Java, por exemplo): a imagem vem de
// baixo pra cima (o gancho avisa em Flip) e é virada aqui, na cópia, linha por linha; assim o
// codificador, a prévia e o replay já recebem de pé.
internal sealed class GameCaptureSource : ICaptureSource {
  [StructLayout(LayoutKind.Sequential)] private struct TextureDesc { public uint width, height, mips, arrays, format, samples, quality, usage, bind, cpu, misc; }
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int TextureFn(IntPtr self, ref TextureDesc desc, IntPtr initial, out IntPtr texture);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int OpenSharedFn(IntPtr self, IntPtr handle, ref Guid iid, out IntPtr resource);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate void ContextFn(IntPtr self, out IntPtr context);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate void DescFn(IntPtr self, out TextureDesc desc);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate void CopyFn(IntPtr self, IntPtr target, IntPtr source);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate void UpdateFn(IntPtr self, IntPtr resource, uint subresource, IntPtr box, IntPtr data, uint rowPitch, uint depthPitch);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate void FlushFn(IntPtr self);
  [StructLayout(LayoutKind.Sequential)] internal struct Box { public uint left, top, front, right, bottom, back; }
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] internal delegate void CopyRegionFn(IntPtr self, IntPtr target, uint targetSub, uint x, uint y, uint z, IntPtr source, uint sourceSub, ref Box box);
  // CopySubresourceRegion do contexto (logo antes do CopyResource, 47).
  internal static CopyRegionFn CopyRegion(IntPtr context) { return Slot<CopyRegionFn>(context, 46); }
  // A imagem de cabeça pra baixo, de pé: cada linha da origem vai pra linha espelhada do destino.
  internal static void FlipCopy(CopyRegionFn copy, IntPtr context, IntPtr target, IntPtr source, uint width, uint height) {
    Box box = new Box { left = 0, right = width, front = 0, back = 1 };
    for (uint y = 0; y < height; y++) {
      box.top = y; box.bottom = y + 1;
      copy(context, target, 0, 0, height - 1 - y, 0, source, 0, ref box);
    }
  }
  // O mesmo na memória (o caminho por outra placa de vídeo).
  internal static void FlipRows(byte[] from, byte[] to, uint pitch, uint height) {
    for (uint y = 0; y < height; y++) Buffer.BlockCopy(from, (int)(y * pitch), to, (int)((height - 1 - y) * pitch), (int)pitch);
  }
  [DllImport("winmm.dll")] private static extern uint timeBeginPeriod(uint period);
  [DllImport("winmm.dll")] private static extern uint timeEndPeriod(uint period);
  private static T Slot<T>(IntPtr obj, int slot) where T : class {
    return (T)(object)Marshal.GetDelegateForFunctionPointer(Marshal.ReadIntPtr(Marshal.ReadIntPtr(obj), slot * IntPtr.Size), typeof(T));
  }
  private static readonly Guid Texture2DIid = new Guid("6f15aaf2-d208-4e89-9ab4-489535d34f9c");
  // Formatos que a conversão de cor (VideoProcessor) recebe: BGRA, RGBA e 10 bits.
  internal static bool FormatSupported(uint format) { return format == 87 || format == 28 || format == 24 || format == 88; }

  private readonly ObsGameHook hook;
  private readonly IntPtr device;
  private IntPtr context, shared;
  private readonly IntPtr[] slots = new IntPtr[3];
  private readonly bool[] busy = new bool[3];
  private readonly object gate = new object();
  private readonly AutoResetEvent tick = new AutoResetEvent(false);
  private readonly Thread timer;
  private volatile bool running = true;
  private readonly uint width, height, format;
  private readonly byte[] memory, flipped;
  private readonly GCHandle memoryPin, flippedPin;
  private readonly bool flip;
  private readonly CopyRegionFn copyRegion;
  private long lastTicks;
  private int copied, skippedBusy, memoryMisses;
  internal uint Width { get { return width; } }
  internal uint Height { get { return height; } }
  internal uint Format { get { return format; } }
  internal bool MemoryMode { get { return memory != null; } }
  internal bool Flipped { get { return flip; } }
  public WaitHandle Ready { get { return tick; } }

  internal GameCaptureSource(IntPtr device, ObsGameHook hook, int fps) {
    this.device = device;
    this.hook = hook;
    width = hook.Width; height = hook.Height; format = hook.Format; flip = hook.Flip;
    if (!FormatSupported(format)) throw new HookException("format", "Formato de imagem do jogo sem suporte (" + format + ").");
    try {
      Slot<ContextFn>(device, 40)(device, out context);
      if (hook.Type == ObsGameHook.CaptureTexture) OpenShared();
      else {
        memory = new byte[(long)hook.Pitch * height];
        memoryPin = GCHandle.Alloc(memory, GCHandleType.Pinned);
        if (flip) { flipped = new byte[memory.Length]; flippedPin = GCHandle.Alloc(flipped, GCHandleType.Pinned); }
      }
      if (flip && memory == null) copyRegion = CopyRegion(context);
      // As 3 texturas daqui: mesmo tamanho e formato do jogo, pra conversão de cor.
      TextureDesc desc = new TextureDesc { width = width, height = height, mips = 1, arrays = 1, format = format, samples = 1, usage = 0, bind = 8 | 32 };
      for (int i = 0; i < slots.Length; i++) {
        int hr = Slot<TextureFn>(device, 5)(device, ref desc, IntPtr.Zero, out slots[i]);
        if (hr < 0) throw new HookException("texture", "Não deu pra criar a textura de cópia (" + hr.ToString("x8") + ").");
      }
    } catch { Dispose(); throw; }
    // O relógio da transmissão: um tique por quadro (timer do Windows em 1 ms).
    timeBeginPeriod(1);
    double interval = 1000.0 / Math.Max(1, fps);
    timer = new Thread(delegate() {
      Stopwatch clock = Stopwatch.StartNew();
      double next = interval;
      while (running) {
        double wait = next - clock.Elapsed.TotalMilliseconds;
        if (wait > 1.5) Thread.Sleep((int)(wait - 0.5));
        else if (wait > 0) Thread.SpinWait(200);
        else { tick.Set(); next += interval; if (clock.Elapsed.TotalMilliseconds - next > interval * 4) next = clock.Elapsed.TotalMilliseconds + interval; }
      }
    });
    timer.IsBackground = true;
    timer.Priority = ThreadPriority.AboveNormal;
    timer.Start();
  }

  // A textura compartilhada do jogo, aberta na placa daqui. Falha = o jogo está em outra
  // placa (notebook com duas): quem chama reconecta pela memória.
  private void OpenShared() {
    if (shared != IntPtr.Zero) { Marshal.Release(shared); shared = IntPtr.Zero; }
    Guid iid = Texture2DIid;
    int hr = Slot<OpenSharedFn>(device, 28)(device, new IntPtr((long)hook.SharedHandle), ref iid, out shared);
    if (hr < 0 || shared == IntPtr.Zero) throw new HookException("adapter", "A imagem do jogo está em outra placa de vídeo (" + hr.ToString("x8") + ").");
    TextureDesc desc;
    Slot<DescFn>(shared, 10)(shared, out desc);
    if (desc.width != width || desc.height != height) throw new HookException("resized", "O jogo mudou de tamanho.");
  }

  public MftTextureEncodeProbe.CapturedInput TakeLatest() {
    int slot = -1;
    lock (gate) {
      for (int i = 0; i < slots.Length; i++) if (!busy[i]) { slot = i; break; }
      if (slot < 0) { skippedBusy++; return null; }
      busy[slot] = true;
    }
    try {
      if (memory == null) {
        if (flip) FlipCopy(copyRegion, context, slots[slot], shared, width, height);
        else Slot<CopyFn>(context, 47)(context, slots[slot], shared);
      } else {
        if (!hook.ReadMemoryFrame(memory)) { memoryMisses++; lock (gate) busy[slot] = false; return null; }
        if (flip) FlipRows(memory, flipped, hook.Pitch, height);
        Slot<UpdateFn>(context, 48)(context, slots[slot], 0, IntPtr.Zero, (flip ? flippedPin : memoryPin).AddrOfPinnedObject(), hook.Pitch, 0);
      }
    } catch { lock (gate) busy[slot] = false; throw; }
    copied++;
    // Horário do quadro (100 ns), sempre crescente.
    long ticks = (long)(Stopwatch.GetTimestamp() * (10000000.0 / Stopwatch.Frequency));
    if (ticks <= lastTicks) ticks = lastTicks + 1;
    lastTicks = ticks;
    int owned = slot;
    return new MftTextureEncodeProbe.CapturedInput(slots[slot], ticks, Stopwatch.GetTimestamp(), delegate { lock (gate) busy[owned] = false; });
  }

  // O gancho refez a captura: mesmo tamanho, reabre a textura; outro tamanho, recomeça.
  public void CheckSource() {
    if (!running) return;
    if (!hook.Poll()) return;
    if (hook.Width != width || hook.Height != height || hook.Format != format || hook.Flip != flip || (hook.Type == ObsGameHook.CaptureTexture) == MemoryMode)
      throw new HookException("resized", "O jogo mudou de tamanho ou de modo (" + hook.Width + "x" + hook.Height + ").");
    if (!MemoryMode) OpenShared();
  }

  public void Stop() { running = false; tick.Set(); }

  public Dictionary<string, object> Snapshot() {
    Dictionary<string, object> r = new Dictionary<string, object>();
    r["width"] = width; r["height"] = height; r["format"] = format; r["memoryMode"] = MemoryMode; r["flipped"] = flip;
    r["copiedFrames"] = copied; r["skippedBusy"] = skippedBusy; r["memoryMisses"] = memoryMisses; r["hookReinitialized"] = hook.Reinitialized;
    return r;
  }

  public void Dispose() {
    running = false;
    try { tick.Set(); } catch { }
    if (timer != null) { timer.Join(500); timeEndPeriod(1); }
    for (int i = 0; i < slots.Length; i++) if (slots[i] != IntPtr.Zero) { Marshal.Release(slots[i]); slots[i] = IntPtr.Zero; }
    if (shared != IntPtr.Zero) { Marshal.Release(shared); shared = IntPtr.Zero; }
    if (context != IntPtr.Zero) { Marshal.Release(context); context = IntPtr.Zero; }
    if (memoryPin.IsAllocated) memoryPin.Free();
    if (flippedPin.IsAllocated) flippedPin.Free();
  }
}
