using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Threading;

// O app demorou a confirmar um quadro (o PC engasgou): o worker de verdade (native-frame-pipe.cs)
// espera em vez de parar, e dois pedidos de quadro-chave que chegam juntos depois não derrubam nada.
// Sem argumento: faz o papel do app e liga a si mesmo como worker.
internal static class PipeStallTest {
  private static int Child(bool patient) {
    if (patient) NativeFramePipe.AckDeadlineMs = NativeFramePipe.FirstAckDeadlineMs = 20000;
    int keys = 0;
    NativeFramePipe pipe = new NativeFramePipe(true, delegate { keys++; return new Dictionary<string, object>(); }, delegate(uint rate) { return new Dictionary<string, object>(); }, delegate { });
    pipe.Continuous = true;
    Stopwatch clock = Stopwatch.StartNew();
    try {
      for (int i = 0; i < 14; i++) {
        Dictionary<string, object> packet = new Dictionary<string, object>();
        packet["sampleTimeTicks"] = 10000000L + i * 166666L; packet["sampleDurationTicks"] = 166666L;
        pipe.Send(new byte[5000], packet);
        Thread.Sleep(100);
      }
      Console.Error.WriteLine("ok keys=" + keys + " slow=" + pipe.Snapshot()["slowAcks"] + " worst=" + pipe.Snapshot()["slowestAckMs"]);
      return 0;
    } catch (Exception error) { Console.Error.WriteLine("stopped after " + clock.ElapsedMilliseconds + " ms: " + error.Message); return 1; }
  }

  // closeAt: o app some nesse quadro. Devolve o que o worker disse no fim e em quantos ms saiu depois disso.
  private static string Run(string mode, int closeAt, out int code, out long exitMs) {
    ProcessStartInfo start = new ProcessStartInfo(Process.GetCurrentProcess().MainModule.FileName, mode);
    start.UseShellExecute = false; start.RedirectStandardInput = start.RedirectStandardOutput = start.RedirectStandardError = true;
    Stopwatch since = Stopwatch.StartNew();
    using (Process child = Process.Start(start)) {
      Stream output = child.StandardOutput.BaseStream, input = child.StandardInput.BaseStream;
      byte[] frame = new byte[5032];
      for (int n = 0; ; n++) {
        int at = 0, read = 1;
        while (at < frame.Length && (read = output.Read(frame, at, frame.Length - at)) > 0) at += read;
        if (read <= 0) break;
        if (n == closeAt) { since.Restart(); child.StandardInput.Close(); break; }
        if (n == 2) Thread.Sleep(1500);
        byte[] ack = new byte[12];
        Buffer.BlockCopy(frame, 12, ack, 0, 4);
        if (n == 3 || n == 4) ack[4] = 1; // quadro-chave
        try { input.Write(ack, 0, ack.Length); input.Flush(); } catch (IOException) { break; }
      }
      string said = child.StandardError.ReadToEnd().Trim();
      child.WaitForExit(); code = child.ExitCode; exitMs = since.ElapsedMilliseconds;
      return said;
    }
  }

  private static int Main(string[] args) {
    if (args.Length == 1) return Child(args[0] == "patient");
    // Sem isto, o .NET escreve a marca do UTF-8 antes da primeira confirmação.
    try { Console.InputEncoding = new System.Text.UTF8Encoding(false); } catch (IOException) { }
    int code, failures = 0; long ms;
    string said = Run("patient", -1, out code, out ms);
    Console.WriteLine("engasgo de 1,5 s, prazo da captura do app: " + code + " · " + said);
    if (code != 0 || !said.StartsWith("ok keys=2 slow=1 ")) { Console.WriteLine("FALHOU: devia seguir, com os dois quadros-chave"); failures++; }
    said = Run("strict", -1, out code, out ms);
    Console.WriteLine("engasgo de 1,5 s, prazo antigo: " + code + " · " + said);
    if (code == 0) { Console.WriteLine("FALHOU: o teste não reproduz o engasgo"); failures++; }
    said = Run("patient", 5, out code, out ms);
    Console.WriteLine("o app fechou: " + code + " em " + ms + " ms · " + said);
    if (code == 0 || ms > 3000) { Console.WriteLine("FALHOU: sem o app, o worker devia sair na hora"); failures++; }
    return failures;
  }
}
