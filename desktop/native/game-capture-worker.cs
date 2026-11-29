using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Web.Script.Serialization;

// Captura de jogo (gancho do OBS) -> conversão de cor e codificador H.264 da placa ->
// quadros pro processo do app (NativeFramePipe, o mesmo protocolo do motor da janela).
//   --classify <pasta do gancho> <hwnd,hwnd,...>
//       quais dessas janelas são jogos (pro seletor), em JSON.
//   --probe <hwnd> <pasta do gancho> [--memory]
//       liga no jogo, lê um pixel do meio da imagem e responde em JSON (teste do gancho).
//   --run <hwnd> <pid do pai> <pasta do gancho> <fps 30|60> <largura máx> <altura máx> <bitrate inicial>
//       transmite até o pai pedir pra parar (evento em WSS_NATIVE_STOP_EVENT).
// Saída: 0 parou normal; 3 o gancho não ligou (o app usa a captura normal da janela);
// 4 o jogo mudou de tamanho (o app recomeça); 1 outro erro. A última linha do stderr é
// um JSON com o motivo, as etapas e o log do gancho.
internal static class GameCaptureWorker {
  internal const int ExitHookFailed = 3, ExitResized = 4;

  [MTAThread] private static int Main(string[] args) {
    JavaScriptSerializer json = new JavaScriptSerializer(); json.MaxJsonLength = 1048576;
    Dictionary<string, object> report = new Dictionary<string, object>();
    ObsGameHook hook = null;
    try {
      if (args.Length >= 3 && args[0] == "--probe") return Probe(args, report, json);
      if (args.Length == 3 && args[0] == "--classify") {
        // --classify <pasta do gancho> <hwnd,hwnd,...>: quais janelas são jogos (JSON no stdout).
        List<IntPtr> windows = new List<IntPtr>();
        foreach (string part in args[2].Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries)) {
          long value;
          if (windows.Count < 256 && Int64.TryParse(part, out value) && value > 0) windows.Add(new IntPtr(value));
        }
        Console.WriteLine(json.Serialize(GameDetect.Classify(Path.GetFullPath(args[1]), windows)));
        return 0;
      }
      if (args.Length != 8 || args[0] != "--run") throw new ArgumentException("invalid game capture invocation");
      long hwndValue; uint parent; int fps, maxWidth, maxHeight; uint bitRate;
      if (!Int64.TryParse(args[1], out hwndValue) || hwndValue <= 0 || !UInt32.TryParse(args[2], out parent)) throw new ArgumentException("invalid window identity");
      if (parent != WgcProbe.ParentPid()) throw new InvalidOperationException("game capture parent differs");
      string hookDir = Path.GetFullPath(args[3]);
      if (!Int32.TryParse(args[4], out fps) || (fps != 30 && fps != 60)) throw new ArgumentException("invalid fps");
      if (!Int32.TryParse(args[5], out maxWidth) || !Int32.TryParse(args[6], out maxHeight) || maxWidth < 320 || maxHeight < 180 || maxWidth > 3840 || maxHeight > 2160) throw new ArgumentException("invalid size");
      if (!UInt32.TryParse(args[7], out bitRate) || bitRate < 500000 || bitRate > 50000000) throw new ArgumentException("invalid bitrate");
      IntPtr window = new IntPtr(hwndValue);
      string stopName = Environment.GetEnvironmentVariable("WSS_NATIVE_STOP_EVENT");
      if (String.IsNullOrEmpty(stopName) || !stopName.StartsWith("Local\\WSS-Native-Stop-")) throw new InvalidOperationException("native stop event missing");

      // Liga no jogo. Textura na placa daqui; se o jogo estiver em outra, pela memória.
      bool memory = false;
      hook = new ObsGameHook(window, hookDir);
      report["hook"] = hook.Steps;
      try { hook.Connect(fps, false, 8000); }
      catch (HookException error) { return HookFailure(report, json, hook, error); }
      report["game"] = Describe(hook);

      // Saída: o tamanho do jogo, cabendo em máx (pares). O codificador vai na placa padrão.
      double scale = Math.Min(1.0, Math.Min(maxWidth / (double)hook.Width, maxHeight / (double)hook.Height));
      uint outWidth = (uint)Math.Max(320, ((int)Math.Round(hook.Width * scale)) & ~1), outHeight = (uint)Math.Max(180, ((int)Math.Round(hook.Height * scale)) & ~1);
      report["output"] = new Dictionary<string, object> { { "width", outWidth }, { "height", outHeight }, { "fps", fps }, { "initialBitRate", bitRate } };
      MftTextureEncodeProbe.ApplicationMode = true;
      MftTextureEncodeProbe.AnyOutputSize = true;
      NativeFramePipe.MaxPayloadBytes = 4194304;
      NativeFramePipe.MaxBitRate = 50000000;
      CodecProbeControls.MaxBitRate = 50000000;
      MftEncoderProbe.InitialBitRate = bitRate;
      // Buffer do codificador: ~1/4 s da taxa (quadro-chave de 1080p sem borrar).
      CodecProbeControls.MaxHrdBytes = 2000000;
      MftEncoderProbe.ApplicationHrdBytes = Math.Max(50000u, Math.Min(2000000u, bitRate / 32));
      Environment.SetEnvironmentVariable("WSS_TEST_NATIVE_EVENTS", "1"); Environment.SetEnvironmentVariable("WSS_TEST_NATIVE_SCATTER_WRITE", "1");
      Environment.SetEnvironmentVariable("WSS_TEST_NATIVE_EVENT_STOP_PENDING", "0"); Environment.SetEnvironmentVariable("WSS_TEST_NATIVE_POLL_STATS", "0"); Environment.SetEnvironmentVariable("WSS_TEST_NATIVE_STAGE_TIMING", "0");

      Dictionary<string, object> adapter;
      using (Windows.Graphics.DirectX.Direct3D11.IDirect3DDevice probe = WgcProbe.HardwareDevice(out adapter)) { }
      ulong luid = UInt64.Parse((string)adapter["luid"], NumberStyles.AllowHexSpecifier);
      report["adapter"] = adapter;

      using (EventWaitHandle stop = EventWaitHandle.OpenExisting(stopName)) {
        for (int attempt = 0; attempt < 2; attempt++) {
          bool drain = false; NativeFramePipe pipe = null; GameCaptureSource source = null; HookException sourceError = null;
          GpuConversionProbe.InputWidth = hook.Width; GpuConversionProbe.InputHeight = hook.Height; GpuConversionProbe.InputFormat = hook.Format;
          Dictionary<string, object> encoderReport = MftEncoderProbe.Execute(luid, "external-sequence", delegate(D3D11ProbeDevice device, IntPtr transform, Dictionary<string, object> entry, List<Action> afterShutdown) {
            if (source != null || sourceError != null) return; // um codificador só
            try { source = new GameCaptureSource(device.Device, hook, fps); }
            catch (HookException error) { sourceError = error; return; }
            pipe = new NativeFramePipe(true, delegate { return CodecProbeControls.RequestKeyFrame(transform); }, delegate(uint rate) { return CodecProbeControls.SetBitRate(transform, rate); }, delegate { drain = true; });
            pipe.Continuous = true;
            Dictionary<string, object> encoding = new Dictionary<string, object>(); entry["encoding"] = encoding;
            try {
              MftTextureEncodeProbe.RunLive(transform, device.Device, source.TakeLatest, source.CheckSource, source.Stop, 28800, false, encoding, afterShutdown,
                pipe.Send, delegate { return fps; }, outWidth, outHeight, delegate { return drain || stop.WaitOne(0); }, false, source.Ready, stop);
            } catch (HookException error) { sourceError = error; }
            finally { GameCaptureSource held = source; afterShutdown.Add(delegate { entry["capture"] = held.Snapshot(); held.Dispose(); }); }
          }, outWidth, outHeight);
          report["encoder"] = encoderReport;
          if (pipe != null) report["pipe"] = pipe.Snapshot();
          if (sourceError != null && sourceError.Stage == "adapter" && !memory) {
            // Outra placa: liga de novo pedindo a cópia pela memória.
            memory = true; report["memoryFallback"] = sourceError.Message;
            hook.Dispose(); hook = new ObsGameHook(window, hookDir); report["hook"] = hook.Steps;
            try { hook.Connect(fps, true, 8000); } catch (HookException error) { return HookFailure(report, json, hook, error); }
            report["game"] = Describe(hook);
            continue;
          }
          if (sourceError != null) {
            report["error"] = sourceError.Message; report["stage"] = sourceError.Stage; report["hookLog"] = hook.HookLog;
            Console.Error.WriteLine(json.Serialize(report));
            return sourceError.Stage == "resized" ? ExitResized : sourceError.Stage == "exit" ? 0 : 1;
          }
          if (source == null) { report["stage"] = "encoder"; throw new InvalidOperationException("nenhum codificador H.264 da placa aceitou"); }
          break;
        }
      }
      report["hookLog"] = hook.HookLog;
      Console.Error.WriteLine(json.Serialize(report));
      return 0;
    } catch (Exception error) {
      report["error"] = error.GetType().Name + ": " + error.Message;
      if (hook != null) report["hookLog"] = hook.HookLog;
      try { Console.Error.WriteLine(json.Serialize(report)); } catch { Console.Error.WriteLine("{\"error\":\"report\"}"); }
      return 1;
    } finally { if (hook != null) hook.Dispose(); }
  }

  private static int HookFailure(Dictionary<string, object> report, JavaScriptSerializer json, ObsGameHook hook, HookException error) {
    report["error"] = error.Message; report["stage"] = error.Stage; report["fallback"] = true; report["hookLog"] = hook.HookLog;
    report["elevated"] = ObsGameHook.CurrentProcessElevated();
    Console.Error.WriteLine(json.Serialize(report));
    return ExitHookFailed;
  }

  private static Dictionary<string, object> Describe(ObsGameHook hook) {
    Dictionary<string, object> r = new Dictionary<string, object>();
    r["executable"] = Path.GetFileName(hook.Executable); r["x64"] = hook.Is64Bit; r["existingHook"] = hook.ExistingHook;
    r["mode"] = hook.Type == ObsGameHook.CaptureTexture ? "texture" : "memory"; r["width"] = hook.Width; r["height"] = hook.Height; r["format"] = hook.Format;
    return r;
  }

  // Teste do gancho: liga, copia a imagem pra uma textura legível e lê o pixel do meio.
  [StructLayout(LayoutKind.Sequential)] private struct TextureDesc { public uint width, height, mips, arrays, format, samples, quality, usage, bind, cpu, misc; }
  [StructLayout(LayoutKind.Sequential)] private struct Mapped { public IntPtr data; public uint rowPitch, depthPitch; }
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int TextureFn(IntPtr self, ref TextureDesc desc, IntPtr initial, out IntPtr texture);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int OpenSharedFn(IntPtr self, IntPtr handle, ref Guid iid, out IntPtr resource);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate void ContextFn(IntPtr self, out IntPtr context);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate void CopyFn(IntPtr self, IntPtr target, IntPtr source);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int MapFn(IntPtr self, IntPtr resource, uint subresource, uint type, uint flags, out Mapped mapped);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate void UnmapFn(IntPtr self, IntPtr resource, uint subresource);
  [DllImport("d3d11.dll")] private static extern int D3D11CreateDevice(IntPtr adapter, int driver, IntPtr software, uint flags, IntPtr levels, uint levelCount, uint sdkVersion, out IntPtr device, out uint featureLevel, out IntPtr context);
  private static T Slot<T>(IntPtr obj, int slot) where T : class {
    return (T)(object)Marshal.GetDelegateForFunctionPointer(Marshal.ReadIntPtr(Marshal.ReadIntPtr(obj), slot * IntPtr.Size), typeof(T));
  }

  private static int Probe(string[] args, Dictionary<string, object> report, JavaScriptSerializer json) {
    long hwndValue;
    if (!Int64.TryParse(args[1], out hwndValue) || hwndValue <= 0) throw new ArgumentException("invalid window");
    bool memory = args.Length > 3 && args[3] == "--memory";
    ObsGameHook hook = new ObsGameHook(new IntPtr(hwndValue), Path.GetFullPath(args[2]));
    IntPtr device = IntPtr.Zero, context = IntPtr.Zero, shared = IntPtr.Zero, staging = IntPtr.Zero;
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
        uint feature;
        // Placa de verdade; sem ela (máquina de teste), o WARP (o mesmo que o jogo de teste usa).
        int hr = D3D11CreateDevice(IntPtr.Zero, 1, IntPtr.Zero, 0x20, IntPtr.Zero, 0, 7, out device, out feature, out context);
        if (hr < 0) hr = D3D11CreateDevice(IntPtr.Zero, 5, IntPtr.Zero, 0x20, IntPtr.Zero, 0, 7, out device, out feature, out context);
        if (hr < 0) throw new InvalidOperationException("D3D11CreateDevice " + hr.ToString("x8"));
        Guid iid = new Guid("6f15aaf2-d208-4e89-9ab4-489535d34f9c");
        hr = Slot<OpenSharedFn>(device, 28)(device, new IntPtr((long)hook.SharedHandle), ref iid, out shared);
        if (hr < 0) { report["error"] = "OpenSharedResource " + hr.ToString("x8"); report["stage"] = "adapter"; report["hookLog"] = hook.HookLog; Console.WriteLine(json.Serialize(report)); return 2; }
        TextureDesc desc = new TextureDesc { width = hook.Width, height = hook.Height, mips = 1, arrays = 1, format = hook.Format, samples = 1, usage = 3, cpu = 0x20000 };
        hr = Slot<TextureFn>(device, 5)(device, ref desc, IntPtr.Zero, out staging);
        if (hr < 0) throw new InvalidOperationException("staging " + hr.ToString("x8"));
        Slot<CopyFn>(context, 47)(context, staging, shared);
        Mapped mapped;
        hr = Slot<MapFn>(context, 14)(context, staging, 0, 1, 0, out mapped);
        if (hr < 0) throw new InvalidOperationException("Map " + hr.ToString("x8"));
        pixel = (uint)Marshal.ReadInt32(mapped.data, (int)(y * mapped.rowPitch + x * 4));
        Slot<UnmapFn>(context, 15)(context, staging, 0);
      }
      report["pixel"] = pixel.ToString("x8", CultureInfo.InvariantCulture);
      report["hookLog"] = hook.HookLog;
      report["ok"] = true;
      Console.WriteLine(json.Serialize(report));
      return 0;
    } finally {
      foreach (IntPtr p in new IntPtr[] { staging, shared, context, device }) if (p != IntPtr.Zero) Marshal.Release(p);
      hook.Dispose();
    }
  }
}
