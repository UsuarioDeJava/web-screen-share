using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Web.Script.Serialization;
using Windows.Graphics.Capture;

// Captura nativa do app: jogo (gancho do OBS), janela ou tela (Windows Graphics Capture) ->
// conversão de cor e codificador H.264 da placa -> quadros pro processo do app
// (NativeFramePipe, o protocolo WSSV).
//   --classify <pasta do gancho> <hwnd,hwnd,...>
//       quais dessas janelas são jogos (pro seletor), em JSON.
//   --probe <fonte> <pasta do gancho> [--memory|--resize]
//       liga na fonte, lê um pixel do meio da imagem e responde em JSON (teste).
//   --flip-test
//       vira uma imagem de teste (metade de cima vermelha, de baixo azul) como a do jogo em
//       OpenGL, na placa e na memória, e confere que ficou de pé, em JSON (teste).
//   --run <fonte> <pid do pai> <pasta do gancho> <fps 30|60> <largura máx> <altura máx> <bitrate inicial>
//       transmite até o pai pedir pra parar (evento em WSS_NATIVE_STOP_EVENT). Com
//       WSS_NATIVE_RESUME=1 (religando uma transmissão no ar), espera o jogo travado voltar.
// Fonte: game:<hwnd> (só o número também é jogo), window:<hwnd>, screen:<x>,<y> (o monitor
// nesse ponto, em pixels de verdade) ou follow:<x>,<y> (a captura "Ativa": a tela onde está o
// mouse, trocando sozinha; avisa cada troca numa linha {"event":"monitor",...} no stderr).
// Jogo em que o gancho não pega vai pela captura da janela.
// Saída: 0 parou normal (ou a janela fechou, etapa "exit"); 3 não deu pra capturar (o app usa a
// captura do navegador); 4 mudou de tamanho e 1 outro erro (o app religa). A última linha do stderr é um
// JSON com o motivo, as etapas e o log do gancho.
internal static class GameCaptureWorker {
  internal const int ExitHookFailed = 3, ExitResized = 4;

  // A fonte pedida: jogo, janela ou tela.
  private sealed class Source {
    internal string Kind; internal IntPtr Window; internal int X, Y;
    internal static Source Parse(string text) {
      Source s = new Source();
      long value;
      if (text.StartsWith("screen:", StringComparison.Ordinal) || text.StartsWith("follow:", StringComparison.Ordinal)) {
        string[] parts = text.Substring(7).Split(',');
        if (parts.Length != 2 || !Int32.TryParse(parts[0], out s.X) || !Int32.TryParse(parts[1], out s.Y)) throw new ArgumentException("invalid screen point");
        s.Kind = text.StartsWith("follow:", StringComparison.Ordinal) ? "follow" : "screen"; return s;
      }
      string number = text;
      s.Kind = "game";
      if (text.StartsWith("window:", StringComparison.Ordinal)) { s.Kind = "window"; number = text.Substring(7); }
      else if (text.StartsWith("game:", StringComparison.Ordinal)) number = text.Substring(5);
      if (!Int64.TryParse(number, out value) || value <= 0) throw new ArgumentException("invalid window identity");
      s.Window = new IntPtr(value);
      return s;
    }
  }

  [MTAThread] private static int Main(string[] args) {
    JavaScriptSerializer json = new JavaScriptSerializer(); json.MaxJsonLength = 1048576;
    Dictionary<string, object> report = new Dictionary<string, object>();
    ObsGameHook hook = null;
    try {
      if (args.Length >= 3 && args[0] == "--probe") return Probe(args, report, json);
      if (args.Length == 1 && args[0] == "--flip-test") return FlipTest(report, json);
      if (args.Length >= 2 && args[0] == "--vdisplay") return VirtualDisplay.Run(args, json);
      if (args.Length == 3 && args[0] == "--classify") {
        List<IntPtr> windows = new List<IntPtr>();
        foreach (string part in args[2].Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries)) {
          long value;
          if (windows.Count < 256 && Int64.TryParse(part, out value) && value > 0) windows.Add(new IntPtr(value));
        }
        Console.WriteLine(json.Serialize(GameDetect.Classify(Path.GetFullPath(args[1]), windows)));
        return 0;
      }
      if (args.Length != 8 || args[0] != "--run") throw new ArgumentException("invalid capture invocation");
      Source source = Source.Parse(args[1]);
      uint parent; int fps, maxWidth, maxHeight; uint bitRate;
      if (!UInt32.TryParse(args[2], out parent)) throw new ArgumentException("invalid parent");
      if (parent != WgcProbe.ParentPid()) throw new InvalidOperationException("capture parent differs");
      string hookDir = Path.GetFullPath(args[3]);
      if (!Int32.TryParse(args[4], out fps) || (fps != 30 && fps != 60)) throw new ArgumentException("invalid fps");
      if (!Int32.TryParse(args[5], out maxWidth) || !Int32.TryParse(args[6], out maxHeight) || maxWidth < 320 || maxHeight < 180 || maxWidth > 3840 || maxHeight > 2160) throw new ArgumentException("invalid size");
      if (!UInt32.TryParse(args[7], out bitRate) || bitRate < 500000 || bitRate > 50000000) throw new ArgumentException("invalid bitrate");
      string stopName = Environment.GetEnvironmentVariable("WSS_NATIVE_STOP_EVENT");
      if (String.IsNullOrEmpty(stopName) || !stopName.StartsWith("Local\\WSS-Native-Stop-")) throw new InvalidOperationException("native stop event missing");
      report["source"] = source.Kind;

      // Jogo: liga o gancho. Textura na placa daqui; se o jogo estiver em outra, pela memória.
      // Não pegou: a captura da janela (mesmo jogo, pela WGC).
      bool memory = false;
      GraphicsCaptureItem item = null;
      FollowCaptureSource.Layout layout = null;
      if (source.Kind == "follow") {
        FollowCaptureSource.UsePhysicalPixels();
        try { layout = FollowCaptureSource.Measure(); }
        catch (HookException error) { return CaptureFailure(report, json, null, error); }
        FollowCaptureSource.Announce = delegate(string line) { try { Console.Error.WriteLine(line); Console.Error.Flush(); } catch { } };
        report["monitors"] = layout.Monitors;
      }
      if (source.Kind == "game") {
        hook = new ObsGameHook(source.Window, hookDir) { Patient = Environment.GetEnvironmentVariable("WSS_NATIVE_RESUME") == "1" };
        report["hook"] = hook.Steps;
        try { hook.Connect(fps, false, hook.Patient ? 20000 : 8000); report["game"] = Describe(hook); }
        catch (HookException error) {
          report["hookFailure"] = new Dictionary<string, object> { { "stage", error.Stage }, { "error", error.Message }, { "hookLog", hook.HookLog } };
          hook.Dispose(); hook = null;
          source.Kind = "window"; report["source"] = "window";
          // O app avisa na hora (o relatório só sai no fim).
          try { Console.Error.WriteLine(json.Serialize(new Dictionary<string, object> { { "event", "hook-failed" }, { "stage", error.Stage }, { "error", error.Message } })); Console.Error.Flush(); } catch { }
        }
      }
      if (source.Kind != "game" && source.Kind != "follow") {
        try { item = WgcCaptureSource.Item(source.Kind == "window" ? source.Window : IntPtr.Zero, source.X, source.Y); }
        catch (HookException error) { return CaptureFailure(report, json, null, error); }
        catch (Exception error) { return CaptureFailure(report, json, null, new HookException("wgc", error.Message)); }
      }
      uint inputWidth = layout != null ? layout.CanvasWidth : hook != null ? hook.Width : (uint)item.Size.Width;
      uint inputHeight = layout != null ? layout.CanvasHeight : hook != null ? hook.Height : (uint)item.Size.Height;
      if (inputWidth < 64 || inputHeight < 64) return CaptureFailure(report, json, hook, new HookException("wgc", "Tamanho sem suporte (" + inputWidth + "x" + inputHeight + ")."));

      // Saída: o tamanho da fonte, cabendo em máx (pares). O codificador vai na placa padrão. Na
      // "Ativa", o tamanho é o da maior tela (as outras cabem nele sem esticar).
      uint baseWidth = layout != null ? layout.ReferenceWidth : inputWidth, baseHeight = layout != null ? layout.ReferenceHeight : inputHeight;
      uint outWidth, outHeight;
      OutputSize(baseWidth, baseHeight, maxWidth, maxHeight, false, out outWidth, out outHeight);
      bool compatibleTried = false, smallerTried = false;
      List<object> refusals = new List<object>();
      MftEncoderProbe.Compatible = false;
      report["output"] = new Dictionary<string, object> { { "width", outWidth }, { "height", outHeight }, { "fps", fps }, { "initialBitRate", bitRate } };
      MftTextureEncodeProbe.ApplicationMode = true;
      MftTextureEncodeProbe.AnyOutputSize = true;
      NativeFramePipe.MaxPayloadBytes = 4194304;
      NativeFramePipe.MaxBitRate = 50000000;
      NativeFramePipe.AckDeadlineMs = NativeFramePipe.FirstAckDeadlineMs = 20000;
      CodecProbeControls.MaxBitRate = 50000000;
      MftEncoderProbe.InitialBitRate = bitRate;
      CodecProbeControls.MaxHrdBytes = 2000000;
      MftEncoderProbe.ApplicationHrdBytes = Math.Max(50000u, Math.Min(2000000u, bitRate / 32));
      MftEncoderProbe.ApplicationGopPictures = (uint)fps * 60; // os outros saem quando pedem (game-capture-host.cjs)
      Environment.SetEnvironmentVariable("WSS_TEST_NATIVE_EVENTS", "1"); Environment.SetEnvironmentVariable("WSS_TEST_NATIVE_SCATTER_WRITE", "1");
      Environment.SetEnvironmentVariable("WSS_TEST_NATIVE_EVENT_STOP_PENDING", "0"); Environment.SetEnvironmentVariable("WSS_TEST_NATIVE_POLL_STATS", "0"); Environment.SetEnvironmentVariable("WSS_TEST_NATIVE_STAGE_TIMING", "0");

      Dictionary<string, object> adapter;
      using (Windows.Graphics.DirectX.Direct3D11.IDirect3DDevice probe = WgcProbe.HardwareDevice(out adapter)) { }
      ulong luid = UInt64.Parse((string)adapter["luid"], NumberStyles.AllowHexSpecifier);
      report["adapter"] = adapter;

      using (EventWaitHandle stop = EventWaitHandle.OpenExisting(stopName)) {
        for (int attempt = 0; attempt < 4; attempt++) {
          bool drain = false; NativeFramePipe pipe = null; ICaptureSource capture = null; HookException sourceError = null;
          GpuConversionProbe.InputWidth = inputWidth; GpuConversionProbe.InputHeight = inputHeight;
          GpuConversionProbe.InputFormat = hook != null ? hook.Format : WgcCaptureSource.Format;
          Dictionary<string, object> encoderReport = MftEncoderProbe.Execute(luid, "external-sequence", delegate(D3D11ProbeDevice device, IntPtr transform, Dictionary<string, object> entry, List<Action> afterShutdown) {
            if (capture != null || sourceError != null) return; // um codificador só
            try {
              capture = hook != null ? (ICaptureSource)new GameCaptureSource(device.Device, hook, fps)
                : layout != null ? (ICaptureSource)new FollowCaptureSource(device.Device, source.X, source.Y, fps, inputWidth, inputHeight)
                : new WgcCaptureSource(device.Device, item, fps);
            }
            catch (HookException error) { sourceError = error; return; }
            pipe = new NativeFramePipe(true, delegate { return CodecProbeControls.RequestKeyFrame(transform); }, delegate(uint rate) { return CodecProbeControls.SetBitRate(transform, rate); }, delegate { drain = true; });
            pipe.Continuous = true;
            Dictionary<string, object> encoding = new Dictionary<string, object>(); entry["encoding"] = encoding;
            try {
              MftTextureEncodeProbe.RunLive(transform, device.Device, capture.TakeLatest, capture.CheckSource, capture.Stop, 28800, false, encoding, afterShutdown,
                pipe.Send, delegate { return fps; }, outWidth, outHeight, delegate { return drain || stop.WaitOne(0); }, false, capture.Ready, stop);
            } catch (HookException error) { sourceError = error; }
            finally { ICaptureSource held = capture; afterShutdown.Add(delegate { entry["capture"] = held.Snapshot(); held.Dispose(); }); }
          }, outWidth, outHeight);
          report["encoder"] = encoderReport;
          if (pipe != null) report["pipe"] = pipe.Snapshot();
          if (sourceError != null && sourceError.Stage == "adapter" && hook != null && !memory) {
            // Jogo em outra placa: liga de novo pedindo a cópia pela memória.
            memory = true; report["memoryFallback"] = sourceError.Message;
            IntPtr window = source.Window;
            hook.Dispose(); hook = new ObsGameHook(window, hookDir); report["hook"] = hook.Steps;
            try { hook.Connect(fps, true, 8000); } catch (HookException error) { return CaptureFailure(report, json, hook, error); }
            report["game"] = Describe(hook);
            continue;
          }
          if (sourceError != null) {
            report["error"] = sourceError.Message; report["stage"] = sourceError.Stage; if (hook != null) report["hookLog"] = hook.HookLog;
            Console.Error.WriteLine(json.Serialize(report));
            return sourceError.Stage == "resized" ? ExitResized : sourceError.Stage == "exit" ? 0 : capture == null ? ExitHookFailed : 1;
          }
          // Nenhum codificador aceitou: tenta de novo no modo compatível (ver MftEncoderProbe) e,
          // por último, também em até 1280x720 com a largura em múltiplo de 16, antes de desistir
          // da captura nativa. Cada tentativa fica no relatório.
          if (capture == null) refusals.Add(Refusal(MftEncoderProbe.Compatible ? "compatible" : "normal", outWidth, outHeight, encoderReport));
          if (capture == null && !compatibleTried) {
            compatibleTried = true; MftEncoderProbe.Compatible = true;
            report["refusals"] = refusals; report["compatible"] = true;
            continue;
          }
          if (capture == null && !smallerTried) {
            uint smallWidth, smallHeight;
            OutputSize(baseWidth, baseHeight, 1280, 720, true, out smallWidth, out smallHeight);
            if (smallWidth != outWidth || smallHeight != outHeight) {
              smallerTried = true;
              report["refusedOutput"] = outWidth + "x" + outHeight;
              outWidth = smallWidth; outHeight = smallHeight;
              report["output"] = new Dictionary<string, object> { { "width", outWidth }, { "height", outHeight }, { "fps", fps }, { "initialBitRate", bitRate }, { "smaller", true } };
              continue;
            }
          }
          // Parou no meio por outro motivo (a placa reiniciou, o app não respondeu): o app liga de novo.
          string lost = capture != null ? LiveError(encoderReport) : null;
          if (lost != null) {
            report["error"] = lost; report["stage"] = "live"; if (hook != null) report["hookLog"] = hook.HookLog;
            Console.Error.WriteLine(json.Serialize(report));
            return 1;
          }
          if (capture == null) { report["stage"] = "encoder"; throw new InvalidOperationException("nenhum codificador H.264 da placa aceitou"); }
          break;
        }
      }
      if (hook != null) report["hookLog"] = hook.HookLog;
      Console.Error.WriteLine(json.Serialize(report));
      return 0;
    } catch (Exception error) {
      report["error"] = error.GetType().Name + ": " + error.Message;
      if (hook != null) report["hookLog"] = hook.HookLog;
      try { Console.Error.WriteLine(json.Serialize(report)); } catch { Console.Error.WriteLine("{\"error\":\"report\"}"); }
      return 1;
    } finally { if (hook != null) hook.Dispose(); }
  }

  // O erro que parou o codificador com a captura já ligada (o Execute guarda no relatório dele).
  private static string LiveError(Dictionary<string, object> encoderReport) {
    object encoders, error;
    if (encoderReport == null || !encoderReport.TryGetValue("encoders", out encoders) || !(encoders is List<object>)) return null;
    foreach (object item in (List<object>)encoders) {
      Dictionary<string, object> entry = item as Dictionary<string, object>;
      if (entry != null && entry.ContainsKey("encoding") && entry.TryGetValue("error", out error)) return Convert.ToString(error);
    }
    return null;
  }

  // O essencial de uma tentativa recusada (o relatório inteiro do codificador não cabe no log).
  private static Dictionary<string, object> Refusal(string mode, uint width, uint height, Dictionary<string, object> encoderReport) {
    List<object> brief = new List<object>();
    object encoders;
    if (encoderReport != null && encoderReport.TryGetValue("encoders", out encoders) && encoders is List<object>)
      foreach (object item in (List<object>)encoders) {
        Dictionary<string, object> e = item as Dictionary<string, object>;
        if (e == null) continue;
        Dictionary<string, object> one = new Dictionary<string, object>();
        foreach (string key in new[] { "name", "setOutputTypeHR", "setInputTypeHR", "outputTypeAttempts", "error" }) { object value; if (e.TryGetValue(key, out value)) one[key] = value; }
        brief.Add(one);
      }
    return new Dictionary<string, object> { { "mode", mode }, { "output", width + "x" + height }, { "encoders", brief } };
  }

  // O tamanho da transmissão: a fonte cabendo em máx, pares (align16: largura em múltiplo de 16,
  // que alguns codificadores exigem; a imagem fica até 15 pixels mais estreita, sem se notar).
  private static void OutputSize(uint width, uint height, int maxWidth, int maxHeight, bool align16, out uint outWidth, out uint outHeight) {
    double scale = Math.Min(1.0, Math.Min(maxWidth / (double)width, maxHeight / (double)height));
    outWidth = (uint)Math.Max(320, ((int)Math.Round(width * scale)) & (align16 ? ~15 : ~1));
    outHeight = (uint)Math.Max(180, ((int)Math.Round(height * scale)) & ~1);
  }

  private static int CaptureFailure(Dictionary<string, object> report, JavaScriptSerializer json, ObsGameHook hook, HookException error) {
    report["error"] = error.Message; report["stage"] = error.Stage; report["fallback"] = true;
    if (hook != null) report["hookLog"] = hook.HookLog;
    report["elevated"] = ObsGameHook.CurrentProcessElevated();
    Console.Error.WriteLine(json.Serialize(report));
    return ExitHookFailed;
  }

  private static Dictionary<string, object> Describe(ObsGameHook hook) {
    Dictionary<string, object> r = new Dictionary<string, object>();
    r["executable"] = Path.GetFileName(hook.Executable); r["x64"] = hook.Is64Bit; r["existingHook"] = hook.ExistingHook;
    r["mode"] = hook.Type == ObsGameHook.CaptureTexture ? "texture" : "memory"; r["width"] = hook.Width; r["height"] = hook.Height; r["format"] = hook.Format;
    r["flip"] = hook.Flip;
    return r;
  }

  // Teste (--flip-test): a mesma virada da captura de jogo em OpenGL (GameCaptureSource), numa
  // imagem 64x32 com a metade de cima vermelha e a de baixo azul. De pé, em cima fica o azul.
  [StructLayout(LayoutKind.Sequential)] private struct InitialData { public IntPtr data; public uint pitch, slicePitch; }
  private static int FlipTest(Dictionary<string, object> report, JavaScriptSerializer json) {
    const uint w = 64, h = 32, red = 0xffff0000, blue = 0xff0000ff;
    byte[] image = new byte[w * h * 4];
    for (uint y = 0; y < h; y++) for (uint x = 0; x < w; x++) BitConverter.GetBytes(y < h / 2 ? red : blue).CopyTo(image, (int)((y * w + x) * 4));
    IntPtr device = IntPtr.Zero, context = IntPtr.Zero, source = IntPtr.Zero, target = IntPtr.Zero, initial = IntPtr.Zero;
    GCHandle pin = GCHandle.Alloc(image, GCHandleType.Pinned);
    try {
      CreateDevice(out device, out context);
      initial = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(InitialData)));
      Marshal.StructureToPtr(new InitialData { data = pin.AddrOfPinnedObject(), pitch = w * 4, slicePitch = w * h * 4 }, initial, false);
      TextureDesc desc = new TextureDesc { width = w, height = h, mips = 1, arrays = 1, format = 87, samples = 1, usage = 0, bind = 8 };
      int hr = Slot<TextureFn>(device, 5)(device, ref desc, initial, out source);
      if (hr < 0) throw new InvalidOperationException("source " + hr.ToString("x8"));
      hr = Slot<TextureFn>(device, 5)(device, ref desc, IntPtr.Zero, out target);
      if (hr < 0) throw new InvalidOperationException("target " + hr.ToString("x8"));
      uint[] before = Pixels(device, context, source, w, h, 87, 2);
      GameCaptureSource.FlipCopy(GameCaptureSource.CopyRegion(context), context, target, source, w, h);
      uint[] after = Pixels(device, context, target, w, h, 87, 2);
      byte[] rows = new byte[image.Length];
      GameCaptureSource.FlipRows(image, rows, w * 4, h);
      uint memoryTop = BitConverter.ToUInt32(rows, 0), memoryBottom = BitConverter.ToUInt32(rows, (int)((h - 1) * w * 4));
      Func<uint[], List<string>> hex = (list) => { List<string> o = new List<string>(); foreach (uint p in list) o.Add(p.ToString("x8", CultureInfo.InvariantCulture)); return o; };
      report["before"] = hex(before); report["after"] = hex(after);
      report["memory"] = hex(new uint[] { memoryTop, memoryBottom });
      // A grade 2x2: 0 e 1 em cima, 2 e 3 embaixo.
      bool gpu = before[0] == red && before[1] == red && before[2] == blue && before[3] == blue && after[0] == blue && after[1] == blue && after[2] == red && after[3] == red;
      bool cpu = memoryTop == blue && memoryBottom == red;
      report["ok"] = gpu && cpu;
      Console.WriteLine(json.Serialize(report));
      return gpu && cpu ? 0 : 1;
    } finally {
      if (initial != IntPtr.Zero) Marshal.FreeHGlobal(initial);
      foreach (IntPtr p in new IntPtr[] { target, source, context, device }) if (p != IntPtr.Zero) Marshal.Release(p);
      pin.Free();
    }
  }

  // Teste (--probe): liga na fonte, copia a imagem pra uma textura legível e lê o pixel do meio.
  [StructLayout(LayoutKind.Sequential)] private struct TextureDesc { public uint width, height, mips, arrays, format, samples, quality, usage, bind, cpu, misc; }
  [StructLayout(LayoutKind.Sequential)] private struct Mapped { public IntPtr data; public uint rowPitch, depthPitch; }
  [StructLayout(LayoutKind.Sequential)] private struct WindowRect { public int left, top, right, bottom; }
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int TextureFn(IntPtr self, ref TextureDesc desc, IntPtr initial, out IntPtr texture);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int OpenSharedFn(IntPtr self, IntPtr handle, ref Guid iid, out IntPtr resource);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate void CopyFn(IntPtr self, IntPtr target, IntPtr source);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int MapFn(IntPtr self, IntPtr resource, uint subresource, uint type, uint flags, out Mapped mapped);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate void UnmapFn(IntPtr self, IntPtr resource, uint subresource);
  [DllImport("d3d11.dll")] private static extern int D3D11CreateDevice(IntPtr adapter, int driver, IntPtr software, uint flags, IntPtr levels, uint levelCount, uint sdkVersion, out IntPtr device, out uint featureLevel, out IntPtr context);
  [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr window, out WindowRect rect);
  [DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int cx, int cy, uint flags);
  private static T Slot<T>(IntPtr obj, int slot) where T : class {
    return (T)(object)Marshal.GetDelegateForFunctionPointer(Marshal.ReadIntPtr(Marshal.ReadIntPtr(obj), slot * IntPtr.Size), typeof(T));
  }

  // Placa de verdade; sem ela (máquina de teste), o WARP (o mesmo que o jogo de teste usa).
  private static void CreateDevice(out IntPtr device, out IntPtr context) {
    uint feature;
    int hr = D3D11CreateDevice(IntPtr.Zero, 1, IntPtr.Zero, 0x20, IntPtr.Zero, 0, 7, out device, out feature, out context);
    if (hr < 0) hr = D3D11CreateDevice(IntPtr.Zero, 5, IntPtr.Zero, 0x20, IntPtr.Zero, 0, 7, out device, out feature, out context);
    if (hr < 0) throw new InvalidOperationException("D3D11CreateDevice " + hr.ToString("x8"));
  }

  // O pixel do meio de uma textura BGRA (cópia pra uma textura que a CPU lê).
  private static uint CenterPixel(IntPtr device, IntPtr context, IntPtr texture, uint width, uint height, uint format) {
    return Pixels(device, context, texture, width, height, format, 1)[0];
  }

  // Uma grade n x n de pixels (n=1: só o do meio), pra teste.
  private static uint[] Pixels(IntPtr device, IntPtr context, IntPtr texture, uint width, uint height, uint format, int n) {
    IntPtr staging = IntPtr.Zero;
    try {
      TextureDesc desc = new TextureDesc { width = width, height = height, mips = 1, arrays = 1, format = format, samples = 1, usage = 3, cpu = 0x20000 };
      int hr = Slot<TextureFn>(device, 5)(device, ref desc, IntPtr.Zero, out staging);
      if (hr < 0) throw new InvalidOperationException("staging " + hr.ToString("x8"));
      Slot<CopyFn>(context, 47)(context, staging, texture);
      Mapped mapped;
      hr = Slot<MapFn>(context, 14)(context, staging, 0, 1, 0, out mapped);
      if (hr < 0) throw new InvalidOperationException("Map " + hr.ToString("x8"));
      uint[] pixels = new uint[n * n];
      for (int j = 0; j < n; j++) for (int i = 0; i < n; i++) {
        uint x = n == 1 ? width / 2 : (uint)((2 * i + 1) * width / (2 * n)), y = n == 1 ? height / 2 : (uint)((2 * j + 1) * height / (2 * n));
        pixels[j * n + i] = (uint)Marshal.ReadInt32(mapped.data, (int)(y * mapped.rowPitch + x * 4));
      }
      Slot<UnmapFn>(context, 15)(context, staging, 0);
      return pixels;
    } finally { if (staging != IntPtr.Zero) Marshal.Release(staging); }
  }

  private static int Probe(string[] args, Dictionary<string, object> report, JavaScriptSerializer json) {
    Source source = Source.Parse(args[1]);
    string hookDir = Path.GetFullPath(args[2]);
    string option = args.Length > 3 ? args[3] : "";
    report["source"] = source.Kind;
    if (option == "--hang") return ProbeHang(source, hookDir, report, json);
    if (source.Kind == "game") return ProbeGame(source.Window, hookDir, option == "--memory", report, json);
    if (source.Kind == "follow") return ProbeFollow(source, args.Length > 4 ? args[4] : "", report, json);
    // Janela ou tela pela WGC.
    IntPtr device = IntPtr.Zero, context = IntPtr.Zero;
    WgcCaptureSource capture = null;
    try {
      GraphicsCaptureItem item = WgcCaptureSource.Item(source.Kind == "window" ? source.Window : IntPtr.Zero, source.X, source.Y);
      CreateDevice(out device, out context);
      capture = new WgcCaptureSource(device, item, 60);
      report["width"] = capture.Width; report["height"] = capture.Height;
      if (!capture.WaitForContent(5000)) throw new HookException("wgc", "Nenhuma imagem em 5 s.");
      // O primeiro quadro pode ser de antes (a tela parada até o Windows mandar a próxima): lê o
      // mais novo, meio segundo depois.
      Thread.Sleep(500);
      capture.WaitForContent(100);
      report["pixel"] = CenterPixel(device, context, capture.CurrentTexture, capture.Width, capture.Height, WgcCaptureSource.Format).ToString("x8", CultureInfo.InvariantCulture);
      if (option == "--grid") {
        List<string> grid = new List<string>();
        foreach (uint p in Pixels(device, context, capture.CurrentTexture, capture.Width, capture.Height, WgcCaptureSource.Format, 5)) grid.Add(p.ToString("x6", CultureInfo.InvariantCulture).Substring(2));
        report["grid"] = grid;
      }
      // --resize: muda o tamanho da janela; a captura segue e, 1 s depois, pede pra religar.
      if (option == "--resize" && source.Kind == "window") {
        WindowRect rect; GetWindowRect(source.Window, out rect);
        SetWindowPos(source.Window, IntPtr.Zero, rect.left, rect.top, (rect.right - rect.left) * 3 / 2, (rect.bottom - rect.top) * 3 / 2, 0x0014);
        int before = capture.ReceivedFrames;
        Thread.Sleep(400);
        capture.WaitForContent(100);
        report["framesAfterResize"] = capture.ReceivedFrames - before;
        report["pixelAfterResize"] = CenterPixel(device, context, capture.CurrentTexture, capture.Width, capture.Height, WgcCaptureSource.Format).ToString("x8", CultureInfo.InvariantCulture);
        bool early = false;
        try { capture.CheckSource(); } catch (HookException) { early = true; }
        report["resizedTooEarly"] = early;
        string stage = null;
        for (int i = 0; i < 40 && stage == null; i++) {
          Thread.Sleep(50); capture.WaitForContent(10);
          try { capture.CheckSource(); } catch (HookException error) { stage = error.Stage; }
        }
        report["resizeStage"] = stage;
      }
      report["capture"] = capture.Snapshot();
      report["ok"] = true;
      Console.WriteLine(json.Serialize(report));
      return 0;
    } catch (HookException error) {
      report["error"] = error.Message; report["stage"] = error.Stage;
      Console.WriteLine(json.Serialize(report));
      return ExitHookFailed;
    } finally {
      if (capture != null) capture.Dispose();
      foreach (IntPtr p in new IntPtr[] { context, device }) if (p != IntPtr.Zero) Marshal.Release(p);
    }
  }

  // Teste da "Ativa" (--probe follow:<x>,<y> <gancho> --follow-test <x2>,<y2>): começa na tela do
  // ponto, lê o pixel do meio da imagem, leva o mouse pra outra tela (perto do canto, pra o
  // cursor não ficar no meio) e espera a troca. Conta quadros pretos no meio da troca.
  [DllImport("user32.dll")] private static extern bool SetCursorPos(int x, int y);
  private static int ProbeFollow(Source source, string target, Dictionary<string, object> report, JavaScriptSerializer json) {
    FollowCaptureSource.UsePhysicalPixels();
    string[] parts = target.Split(',');
    int x2, y2;
    if (parts.Length != 2 || !Int32.TryParse(parts[0], out x2) || !Int32.TryParse(parts[1], out y2)) throw new ArgumentException("invalid follow target");
    IntPtr device = IntPtr.Zero, context = IntPtr.Zero;
    FollowCaptureSource capture = null;
    try {
      FollowCaptureSource.Layout layout = FollowCaptureSource.Measure();
      report["monitors"] = layout.Monitors; report["canvas"] = layout.CanvasWidth + "x" + layout.CanvasHeight;
      List<string> events = new List<string>();
      FollowCaptureSource.Announce = delegate(string line) { lock (events) events.Add(line); };
      SetCursorPos(source.X, source.Y);
      CreateDevice(out device, out context);
      capture = new FollowCaptureSource(device, source.X, source.Y, 60, layout.CanvasWidth, layout.CanvasHeight);
      // Primeira tela: a imagem chega e o pixel do meio é o que está lá.
      string first = ReadFollow(device, context, capture, 5000, null);
      if (first == null) throw new HookException("wgc", "Nenhuma imagem em 5 s.");
      Thread.Sleep(400);
      report["first"] = ReadFollow(device, context, capture, 1000, null);
      FollowCaptureSource.Rect a = capture.ActiveRect;
      report["firstMonitor"] = a.left + "," + a.top + "," + a.right + "," + a.bottom;
      // Outra tela: o mouse vai pra lá; a troca acontece sozinha.
      SetCursorPos(x2, y2);
      Stopwatch wait = Stopwatch.StartNew();
      int black = 0, frames = 0;
      while (capture.Switches == 0 && wait.ElapsedMilliseconds < 5000) {
        string pixel = ReadFollow(device, context, capture, 100, null);
        if (pixel != null) { frames++; if (pixel.Substring(2) == "000000") black++; }
      }
      report["switchMs"] = wait.ElapsedMilliseconds;
      report["switches"] = capture.Switches;
      Thread.Sleep(400);
      for (int i = 0; i < 10; i++) { string pixel = ReadFollow(device, context, capture, 100, null); if (pixel != null) { frames++; if (pixel.Substring(2) == "000000") black++; } }
      report["second"] = ReadFollow(device, context, capture, 1000, null);
      FollowCaptureSource.Rect b = capture.ActiveRect;
      report["secondMonitor"] = b.left + "," + b.top + "," + b.right + "," + b.bottom;
      report["framesDuringSwitch"] = frames; report["blackFrames"] = black;
      lock (events) report["events"] = new List<string>(events);
      report["capture"] = capture.Snapshot();
      report["ok"] = capture.Switches > 0;
      Console.WriteLine(json.Serialize(report));
      return 0;
    } catch (HookException error) {
      report["error"] = error.Message; report["stage"] = error.Stage;
      Console.WriteLine(json.Serialize(report));
      return ExitHookFailed;
    } finally {
      if (capture != null) capture.Dispose();
      foreach (IntPtr p in new IntPtr[] { context, device }) if (p != IntPtr.Zero) Marshal.Release(p);
    }
  }
  // Pega um quadro da "Ativa" e lê o pixel do meio da parte com imagem (null: nada em ms).
  private static string ReadFollow(IntPtr device, IntPtr context, FollowCaptureSource capture, int milliseconds, string unused) {
    Stopwatch wait = Stopwatch.StartNew();
    while (wait.ElapsedMilliseconds < milliseconds) {
      MftTextureEncodeProbe.CapturedInput frame = capture.TakeLatest();
      if (frame != null) {
        try {
          uint[] p = PixelsAt(device, context, frame.Texture, capture.CanvasWidth, capture.CanvasHeight, WgcCaptureSource.Format, frame.ContentWidth / 2, frame.ContentHeight / 2);
          return p[0].ToString("x8", CultureInfo.InvariantCulture);
        } finally { frame.Dispose(); }
      }
      Thread.Sleep(16);
    }
    return null;
  }
  private static uint[] PixelsAt(IntPtr device, IntPtr context, IntPtr texture, uint width, uint height, uint format, uint x, uint y) {
    IntPtr staging = IntPtr.Zero;
    try {
      TextureDesc desc = new TextureDesc { width = width, height = height, mips = 1, arrays = 1, format = format, samples = 1, usage = 3, cpu = 0x20000 };
      int hr = Slot<TextureFn>(device, 5)(device, ref desc, IntPtr.Zero, out staging);
      if (hr < 0) throw new InvalidOperationException("staging " + hr.ToString("x8"));
      Slot<CopyFn>(context, 47)(context, staging, texture);
      Mapped mapped;
      hr = Slot<MapFn>(context, 14)(context, staging, 0, 1, 0, out mapped);
      if (hr < 0) throw new InvalidOperationException("Map " + hr.ToString("x8"));
      uint pixel = (uint)Marshal.ReadInt32(mapped.data, (int)(y * mapped.rowPitch + x * 4));
      Slot<UnmapFn>(context, 15)(context, staging, 0);
      return new uint[] { pixel };
    } finally { if (staging != IntPtr.Zero) Marshal.Release(staging); }
  }

  // Teste (--probe <fonte> <gancho> --hang): a captura com o programa travado ("Não respondendo").
  // Trava o jogo de teste por 16 s, clica nele (o Windows troca a janela pela esbranquiçada) e
  // segue pegando quadros até uns segundos depois de ele voltar. Conta, a cada segundo, o que chegou.
  [DllImport("user32.dll")] private static extern bool PostMessageW(IntPtr window, uint message, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll")] private static extern bool IsHungAppWindow(IntPtr window);
  [DllImport("user32.dll")] private static extern bool IsWindow(IntPtr window);
  [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern IntPtr FindWindowW(string className, string title);
  [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] private static extern void mouse_event(uint flags, int x, int y, uint data, UIntPtr extra);
  private static int ProbeHang(Source source, string hookDir, Dictionary<string, object> report, JavaScriptSerializer json) {
    ObsGameHook hook = null; ICaptureSource capture = null; IntPtr device = IntPtr.Zero, context = IntPtr.Zero;
    List<object> seconds = new List<object>(); report["seconds"] = seconds;
    try {
      CreateDevice(out device, out context);
      if (source.Kind == "game") {
        hook = new ObsGameHook(source.Window, hookDir);
        hook.Connect(60, false, 15000);
        report["game"] = Describe(hook);
        capture = new GameCaptureSource(device, hook, 60);
      } else capture = new WgcCaptureSource(device, WgcCaptureSource.Item(source.Window, 0, 0), 60);
      WindowRect rect; GetWindowRect(source.Window, out rect);
      Stopwatch clock = Stopwatch.StartNew(); long next = 1000; int taken = 0, clicks = 0; bool hung = false, ghost = false, asked = false; HookException stopped = null;
      while (clock.ElapsedMilliseconds < 26000 && stopped == null) {
        capture.Ready.WaitOne(100);
        try {
          capture.CheckSource();
          MftTextureEncodeProbe.CapturedInput frame = capture.TakeLatest();
          if (frame != null) { taken++; frame.Dispose(); }
        } catch (HookException error) { stopped = error; }
        if (!asked && clock.ElapsedMilliseconds >= 2000) { asked = true; PostMessageW(source.Window, 0x8001, new IntPtr(16), IntPtr.Zero); }
        if (clock.ElapsedMilliseconds < next && stopped == null) continue;
        next += 1000;
        // Cliques na janela travada: é com eles que o Windows mostra a janela esbranquiçada.
        if (asked && clicks < 8) {
          clicks++;
          SetForegroundWindow(source.Window); SetCursorPos((rect.left + rect.right) / 2, rect.top + 12);
          mouse_event(2, 0, 0, 0, UIntPtr.Zero); mouse_event(4, 0, 0, 0, UIntPtr.Zero);
          SetCursorPos(5, 5);
        }
        bool hungNow = IsHungAppWindow(source.Window), ghostNow = FindWindowW("Ghost", null) != IntPtr.Zero;
        hung |= hungNow; ghost |= ghostNow;
        Dictionary<string, object> shot = capture.Snapshot();
        object received; if (!shot.TryGetValue("receivedFrames", out received)) received = shot["copiedFrames"];
        seconds.Add(new Dictionary<string, object> { { "ms", clock.ElapsedMilliseconds }, { "taken", taken }, { "received", received }, { "hung", hungNow }, { "ghost", ghostNow },
          { "window", IsWindow(source.Window) }, { "visible", IsWindowVisible(source.Window) } });
      }
      report["hung"] = hung; report["ghost"] = ghost; report["taken"] = taken; report["stoppedAt"] = stopped == null ? (object)null : clock.ElapsedMilliseconds;
      if (stopped != null) { report["stage"] = stopped.Stage; report["error"] = stopped.Message; }
      report["capture"] = capture.Snapshot();
      if (hook != null) report["hookLog"] = hook.HookLog;
      report["ok"] = stopped == null;
      Console.WriteLine(json.Serialize(report));
      return 0;
    } catch (HookException error) {
      report["error"] = error.Message; report["stage"] = error.Stage;
      Console.WriteLine(json.Serialize(report));
      return ExitHookFailed;
    } finally {
      if (capture != null) capture.Dispose();
      if (hook != null) hook.Dispose();
      foreach (IntPtr p in new IntPtr[] { context, device }) if (p != IntPtr.Zero) Marshal.Release(p);
    }
  }

  private static int ProbeGame(IntPtr window, string hookDir, bool memory, Dictionary<string, object> report, JavaScriptSerializer json) {
    ObsGameHook hook = new ObsGameHook(window, hookDir);
    IntPtr device = IntPtr.Zero, context = IntPtr.Zero, shared = IntPtr.Zero;
    try {
      report["hook"] = hook.Steps;
      try { hook.Connect(60, memory, 15000); }
      catch (HookException error) { report["error"] = error.Message; report["stage"] = error.Stage; report["hookLog"] = hook.HookLog; Console.WriteLine(json.Serialize(report)); return ExitHookFailed; }
      report["game"] = Describe(hook);
      // Espera uns quadros e lê o pixel do meio (na textura ou na cópia pela memória).
      Thread.Sleep(500);
      uint x = hook.Width / 2, y = hook.Height / 2; uint pixel;
      if (hook.Type == ObsGameHook.CaptureMemory) {
        byte[] buffer = new byte[(long)hook.Pitch * hook.Height];
        bool read = false;
        for (int i = 0; i < 40 && !read; i++) { read = hook.ReadMemoryFrame(buffer); if (!read) Thread.Sleep(25); }
        if (!read) throw new InvalidOperationException("memory frame unavailable");
        pixel = BitConverter.ToUInt32(buffer, (int)(y * hook.Pitch + x * 4));
      } else {
        CreateDevice(out device, out context);
        Guid iid = new Guid("6f15aaf2-d208-4e89-9ab4-489535d34f9c");
        int hr = Slot<OpenSharedFn>(device, 28)(device, new IntPtr((long)hook.SharedHandle), ref iid, out shared);
        if (hr < 0) { report["error"] = "OpenSharedResource " + hr.ToString("x8"); report["stage"] = "adapter"; report["hookLog"] = hook.HookLog; Console.WriteLine(json.Serialize(report)); return 2; }
        pixel = CenterPixel(device, context, shared, hook.Width, hook.Height, hook.Format);
      }
      report["pixel"] = pixel.ToString("x8", CultureInfo.InvariantCulture);
      report["hookLog"] = hook.HookLog;
      report["ok"] = true;
      Console.WriteLine(json.Serialize(report));
      return 0;
    } finally {
      foreach (IntPtr p in new IntPtr[] { shared, context, device }) if (p != IntPtr.Zero) Marshal.Release(p);
      hook.Dispose();
    }
  }
}
