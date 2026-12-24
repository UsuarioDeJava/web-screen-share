using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO.MemoryMappedFiles;
using System.Threading;
using System.Windows.Forms;

// O gancho avisa "pronto" e a imagem daquele instante já não existe: o jogo refez a tela ao abrir
// (ou no meio da transmissão). O app tem que esperar a imagem seguinte, e só desistir se ela não
// vier. Aqui, este mesmo programa (--game) faz o papel do jogo com o gancho dentro.
//   hook-retry-test.exe <pasta do gancho do OBS>
internal static class HookRetryTest {
  private static int failures;
  private static void Check(bool ok, string label) { Console.WriteLine((ok ? "OK   " : "FAIL ") + label); if (!ok) failures++; }
  private static string Name(string prefix) { return prefix + Process.GetCurrentProcess().Id.ToString(CultureInfo.InvariantCulture); }

  [STAThread]
  private static int Main(string[] args) {
    if (args.Length == 2 && args[0] == "--game") return Game(args[1]);
    string hookDir = args[0];
    using (Process game = Start("late")) {
      using (ObsGameHook hook = new ObsGameHook(Window(game), hookDir)) {
        Stopwatch clock = Stopwatch.StartNew();
        try { hook.Connect(60, false, 8000); } catch (HookException error) { Check(false, "liga quando a imagem demora: " + error.Stage + ": " + error.Message); }
        Check(hook.Width == 640 && hook.Height == 360 && hook.SharedHandle == 0x1234, "liga na imagem que veio depois (" + hook.Width + "x" + hook.Height + ", " + clock.ElapsedMilliseconds + " ms)");
        Check(String.Join(" | ", hook.Steps.ToArray()).Contains("image gone, waiting"), "a primeira não existia: " + String.Join(" | ", hook.Steps.ToArray()));
        // No meio da transmissão.
        int before = hook.Reinitialized;
        game.StandardInput.WriteLine("again");
        bool back = false; string failed = null;
        for (clock.Restart(); clock.ElapsedMilliseconds < 3000 && !back && failed == null; Thread.Sleep(10)) {
          try { back = hook.Poll(); } catch (HookException error) { failed = error.Stage; }
        }
        Check(back && failed == null && hook.Reinitialized == before + 1 && hook.SharedHandle == 0x1235, "no meio da transmissão, espera a imagem nova (" + (failed ?? clock.ElapsedMilliseconds + " ms") + ")");
      }
      game.Kill();
    }
    using (Process game = Start("never")) {
      using (ObsGameHook hook = new ObsGameHook(Window(game), hookDir)) {
        Stopwatch clock = Stopwatch.StartNew(); string stage = null;
        try { hook.Connect(60, false, 1000); } catch (HookException error) { stage = error.Stage; }
        Check(stage == "map" && clock.ElapsedMilliseconds > 3500 && clock.ElapsedMilliseconds < 9000, "se a imagem nunca vem, desiste (" + stage + ", " + clock.ElapsedMilliseconds + " ms)");
      }
      game.Kill();
    }
    Console.WriteLine(failures == 0 ? "TUDO OK" : failures + " falha(s)");
    return failures == 0 ? 0 : 1;
  }

  private static Process Start(string mode) {
    ProcessStartInfo start = new ProcessStartInfo(Process.GetCurrentProcess().MainModule.FileName, "--game " + mode);
    start.UseShellExecute = false; start.RedirectStandardOutput = true; start.RedirectStandardInput = true;
    return Process.Start(start);
  }
  private static IntPtr Window(Process game) { return new IntPtr(Int64.Parse(game.StandardOutput.ReadLine(), CultureInfo.InvariantCulture)); }

  // O jogo com o gancho: a ficha, os sinais e, com atraso, a imagem.
  private static readonly List<IDisposable> kept = new List<IDisposable>();
  private static int Game(string mode) {
    Form form = new Form { Text = "Jogo do teste", Width = 640, Height = 360, ShowInTaskbar = false };
    long window = form.Handle.ToInt64();
    MemoryMappedFile infoFile = MemoryMappedFile.CreateNew(Name("CaptureHook_HookInfo"), 648);
    MemoryMappedViewAccessor info = infoFile.CreateViewAccessor();
    foreach (string name in new[] { "CaptureHook_Restart", "CaptureHook_Stop", "CaptureHook_Exit" }) kept.Add(new EventWaitHandle(false, EventResetMode.AutoReset, Name(name)));
    foreach (string name in new[] { "CaptureHook_TextureMutex1", "CaptureHook_TextureMutex2" }) kept.Add(new Mutex(false, Name(name)));
    EventWaitHandle init = new EventWaitHandle(false, EventResetMode.AutoReset, Name("CaptureHook_Initialize"));
    EventWaitHandle ready = new EventWaitHandle(false, EventResetMode.AutoReset, Name("CaptureHook_HookReady"));
    Action<int, bool> publish = delegate(int id, bool image) {
      if (image) {
        MemoryMappedFile data = MemoryMappedFile.CreateNew("CaptureHook_Texture_" + window.ToString(CultureInfo.InvariantCulture) + "_" + id.ToString(CultureInfo.InvariantCulture), 8);
        using (MemoryMappedViewAccessor view = data.CreateViewAccessor()) view.Write(0, 0x1232 + id);
        kept.Add(data);
      }
      info.Write(0, 1); info.Write(4, 8); info.Write(8, 1); info.Write(12, (uint)window); info.Write(16, 28);
      info.Write(20, 640); info.Write(24, 360); info.Write(40, id); info.Write(44, 8);
      ready.Set();
    };
    Thread hook = new Thread(delegate() {
      init.WaitOne();
      publish(1, false);
      if (mode == "never") return;
      Thread.Sleep(700);
      publish(2, true);
      while (Console.ReadLine() == "again") { publish(7, false); Thread.Sleep(500); publish(3, true); }
    });
    hook.IsBackground = true;
    form.Shown += delegate { Console.WriteLine(window.ToString(CultureInfo.InvariantCulture)); Console.Out.Flush(); hook.Start(); };
    Application.Run(form);
    return 0;
  }
}
