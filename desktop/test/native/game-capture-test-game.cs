using System;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

// "Jogo" de teste da captura de jogo: uma janela D3D11 que pinta a tela de uma cor só
// (R 0x33, G 0x66, B 0x99) e apresenta 60 vezes por segundo. O gancho do OBS pega o Present
// dela, e o --probe do game-capture-worker confere a cor do meio. Uso: test-game.exe [segundos] [fullscreen]
// A mensagem WM_APP+1 trava o jogo por wParam segundos, como um jogo "Não respondendo".
internal static class GameCaptureTestGame {
  [StructLayout(LayoutKind.Sequential)] private struct SwapChainDesc {
    public uint width, height, refreshNumerator, refreshDenominator, format, scanline, scaling;
    public uint sampleCount, sampleQuality, usage, bufferCount;
    public IntPtr window; public int windowed; public uint swapEffect, flags;
  }
  [DllImport("d3d11.dll")] private static extern int D3D11CreateDeviceAndSwapChain(IntPtr adapter, int driver, IntPtr software, uint flags, IntPtr levels, uint count, uint sdk, ref SwapChainDesc desc, out IntPtr swap, out IntPtr device, out uint level, out IntPtr context);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int GetBufferFn(IntPtr self, uint index, ref Guid iid, out IntPtr surface);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int PresentFn(IntPtr self, uint sync, uint flags);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate int TargetFn(IntPtr self, IntPtr resource, IntPtr desc, out IntPtr view);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate void SetTargetsFn(IntPtr self, uint count, ref IntPtr views, IntPtr depth);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] private delegate void ClearFn(IntPtr self, IntPtr view, float[] color);
  private static T Slot<T>(IntPtr obj, int slot) where T : class {
    return (T)(object)Marshal.GetDelegateForFunctionPointer(Marshal.ReadIntPtr(Marshal.ReadIntPtr(obj), slot * IntPtr.Size), typeof(T));
  }

  private sealed class GameForm : Form {
    protected override void WndProc(ref Message m) {
      if (m.Msg == 0x8001) { Thread.Sleep(Math.Min(60, m.WParam.ToInt32()) * 1000); return; }
      base.WndProc(ref m);
    }
  }

  [STAThread] private static int Main(string[] args) {
    int seconds = args.Length > 0 ? Int32.Parse(args[0]) : 120;
    Form form = new GameForm { Text = "WSS Test Game", ClientSize = new System.Drawing.Size(640, 360), StartPosition = FormStartPosition.Manual, Left = 40, Top = 40 };
    // "fullscreen": janela sem borda do tamanho da tela (como um jogo em tela cheia).
    if (args.Length > 1 && args[1] == "fullscreen") { form.FormBorderStyle = FormBorderStyle.None; form.Bounds = Screen.PrimaryScreen.Bounds; }
    form.Show();
    Application.DoEvents();
    SwapChainDesc desc = new SwapChainDesc { width = 640, height = 360, refreshNumerator = 60, refreshDenominator = 1, format = 87, sampleCount = 1, usage = 0x20, bufferCount = 2, window = form.Handle, windowed = 1, swapEffect = 4 };
    IntPtr swap, device, context; uint level;
    // Placa de verdade (no CI, o "Microsoft Basic Render Driver"); sem ela, WARP.
    int hr = D3D11CreateDeviceAndSwapChain(IntPtr.Zero, 1, IntPtr.Zero, 0x20, IntPtr.Zero, 0, 7, ref desc, out swap, out device, out level, out context);
    if (hr < 0) hr = D3D11CreateDeviceAndSwapChain(IntPtr.Zero, 5, IntPtr.Zero, 0x20, IntPtr.Zero, 0, 7, ref desc, out swap, out device, out level, out context);
    if (hr < 0) { Console.Error.WriteLine("D3D11CreateDeviceAndSwapChain " + hr.ToString("x8")); return 1; }
    Guid texture = new Guid("6f15aaf2-d208-4e89-9ab4-489535d34f9c");
    IntPtr back, view;
    hr = Slot<GetBufferFn>(swap, 9)(swap, 0, ref texture, out back);
    if (hr < 0) { Console.Error.WriteLine("GetBuffer " + hr.ToString("x8")); return 1; }
    hr = Slot<TargetFn>(device, 9)(device, back, IntPtr.Zero, out view);
    if (hr < 0) { Console.Error.WriteLine("CreateRenderTargetView " + hr.ToString("x8")); return 1; }
    Marshal.Release(back);
    float[] color = { 0x33 / 255f, 0x66 / 255f, 0x99 / 255f, 1f };
    Console.WriteLine(form.Handle.ToInt64());
    Console.Out.Flush();
    DateTime end = DateTime.UtcNow.AddSeconds(seconds);
    while (form.Visible && DateTime.UtcNow < end) {
      Application.DoEvents();
      // Flip model: o alvo sai da saída a cada Present, liga de novo antes de pintar.
      Slot<SetTargetsFn>(context, 33)(context, 1, ref view, IntPtr.Zero);
      Slot<ClearFn>(context, 50)(context, view, color);
      Slot<PresentFn>(swap, 8)(swap, 1, 0);
    }
    return 0;
  }
}
