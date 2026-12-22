// Janela da instalação: a mesma cara da janela de início do app (pages/splash.html) no lugar
// da janela padrão do instalador. Quem instala abre ela e passa a versão, o PID de quem ela
// acompanha, a pasta onde o app é extraído e o tamanho do app (KB); ela fica até o processo
// acompanhado terminar e mostra o progresso pelo tanto que já foi extraído. Deu certo: some
// devagar (o app abre em seguida, com a janela de início dele). Deu errado: avisa e fecha no
// clique. Quem abre: o instalador antigo (build/installer.nsh) e o app (velopack.js), na
// passagem para o Velopack e ao aplicar uma atualização: com --update <versão> <raiz> <KB>
// [<exe>], ela acompanha o Update.exe do Velopack daquela raiz e, se receber o exe, abre ele
// quando o Update.exe terminar bem. Com --swap, é ela que troca a versão preparada pelo app
// (a classe Swap, abaixo), e a janela só aparece se a troca demorar.
using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading;
using Microsoft.Win32;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Runtime.InteropServices;
using System.Windows.Forms;

static class InstallSplashProgram
{
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

    [STAThread]
    static int Main(string[] args)
    {
        try { SetProcessDPIAware(); } catch { }
        Application.EnableVisualStyles();
        if (args.Length > 0 && args[0] == "--swap") return Swap.Run(args);
        if (args.Length > 0 && args[0] == "--update")
        {
            string root = args.Length > 2 ? args[2] : "";
            long kb = 0;
            if (args.Length > 3) long.TryParse(args[3], out kb);
            var form = new InstallSplash(args.Length > 1 ? args[1] : "", 0, Path.Combine(root, "packages", "VelopackTemp"), kb * 1024);
            form.Follow(Path.Combine(root, "Update.exe"), args.Length > 4 ? args[4] : "");
            Application.Run(form);
            return 0;
        }
        string version = args.Length > 0 ? args[0] : "";
        int parent = 0;
        if (args.Length > 1) int.TryParse(args[1], out parent);
        string extractDir = args.Length > 2 ? args[2] : "";
        long totalKb = 0;
        if (args.Length > 3) long.TryParse(args[3], out totalKb);
        Application.Run(new InstallSplash(version, parent, extractDir, totalKb * 1024));
        return 0;
    }
}

// Os textos na língua do app (WSS_LANG, que o app passa para quem ele abre) ou, sem ela, na do
// Windows. Língua que não está aqui: inglês.
static class Texts
{
    static readonly string[][] All =
    {
        //           língua  falhou                                    com a versão             sem a versão         fechar                     versão
        new[] { "pt", "Não foi possível instalar.",       "Instalando a versão {0}",      "Instalando",        "Clique para fechar",       "versão {0}" },
        new[] { "en", "Couldn't install.",                "Installing version {0}",       "Installing",        "Click to close",           "version {0}" },
        new[] { "es", "No se pudo instalar.",             "Instalando la versión {0}",    "Instalando",        "Haz clic para cerrar",     "versión {0}" },
        new[] { "fr", "Impossible d'installer.",          "Installation de la version {0}", "Installation",    "Cliquez pour fermer",      "version {0}" },
        new[] { "de", "Installation nicht möglich.",      "Version {0} wird installiert", "Wird installiert",  "Zum Schließen klicken",    "Version {0}" },
        new[] { "it", "Impossibile installare.",          "Installazione della versione {0}", "Installazione", "Fai clic per chiudere",    "versione {0}" },
        new[] { "ru", "Не удалось установить.",           "Установка версии {0}",         "Установка",         "Нажмите, чтобы закрыть",   "версия {0}" },
        new[] { "ja", "インストールできませんでした。",    "バージョン{0}をインストール中", "インストール中",     "クリックして閉じる",        "バージョン{0}" },
        new[] { "zh", "无法安装。",                        "正在安装版本 {0}",              "正在安装",           "点击关闭",                  "版本 {0}" },
    };
    static readonly string[] Now = Pick();

    static string[] Pick()
    {
        string lang = Environment.GetEnvironmentVariable("WSS_LANG");
        if (string.IsNullOrEmpty(lang)) try { lang = System.Globalization.CultureInfo.CurrentUICulture.Name; } catch { lang = "en"; }
        lang = lang.Split('-')[0].ToLowerInvariant();
        foreach (var row in All) if (row[0] == lang) return row;
        return All[1];
    }

    public static string Failed { get { return Now[1]; } }
    public static string InstallingVersion { get { return Now[2]; } }
    public static string Installing { get { return Now[3]; } }
    public static string Close { get { return Now[4]; } }
    public static string Version { get { return Now[5]; } }
}

sealed class InstallSplash : Form
{
    [DllImport("user32.dll")] static extern bool ReleaseCapture();
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);

    static readonly Color Bg = Color.FromArgb(7, 8, 13);
    static readonly Color Ink = Color.FromArgb(238, 240, 248);
    static readonly Color Muted = Color.FromArgb(155, 161, 182);
    static readonly Color Faint = Color.FromArgb(125, 132, 154);
    static readonly Color Bad = Color.FromArgb(255, 107, 129);

    readonly float s;
    readonly Bitmap logo;
    readonly string version;
    Process parent;
    string updater = ""; // --update: o Update.exe que ela procura e acompanha
    string openAfter = "";
    Thread followed; // --swap: a troca, que roda ao lado
    readonly Stopwatch clock = Stopwatch.StartNew();
    readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer();
    readonly Bitmap face; // o ícone já arredondado, no tamanho certo (desenhado sem escala)
    double closeAt = -1;
    bool failed;
    // Progresso: a preparação anda até 10%, a extração (a maior parte do tempo) de 10% a 90%;
    // depois a cópia para a pasta do app e os atalhos vão andando até 99%; 100% quando o
    // processo acompanhado termina bem.
    readonly string extractDir;
    readonly long totalBytes;
    volatile float target = -1; // -1: sem como medir (a barra só corre)
    float shown;
    double extractedAt = -1;

    public InstallSplash(string version, int parentId, string extractDir, long totalBytes)
    {
        this.extractDir = extractDir;
        this.totalBytes = totalBytes;
        this.version = version;
        using (var g = CreateGraphics()) s = g.DpiX / 96f;
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.Manual;
        ClientSize = new Size(Px(300), Px(330));
        BackColor = Bg;
        DoubleBuffered = true;
        ShowInTaskbar = true;
        Text = "Web Screen Share";
        Opacity = 0;
        using (var stream = typeof(InstallSplash).Assembly.GetManifestResourceStream("icon.png"))
            logo = stream != null ? new Bitmap(stream) : null;
        if (logo != null) Icon = Icon.FromHandle(new Bitmap(logo, 64, 64).GetHicon());
        face = RoundedFace(logo, Px(84), Px(22));
        if (totalBytes > 0 && extractDir.Length > 0)
        {
            target = 0;
            var measure = new Thread(Measure) { IsBackground = true };
            measure.Start();
        }
        // O handle aberto já: sem ele, o código de saída não fica legível depois que o processo termina.
        try { if (parentId > 0) { parent = Process.GetProcessById(parentId); var handle = parent.Handle; } } catch { parent = null; }
        if (parent == null) closeAt = 1.5; // sem instalador pra acompanhar
        timer.Interval = 16;
        timer.Tick += (sender, e) => Tick();
        timer.Start();
    }

    public void Follow(string updaterPath, string exe)
    {
        updater = updaterPath;
        openAfter = exe;
        closeAt = -1;
    }

    public void FollowThread(Thread thread)
    {
        followed = thread;
        closeAt = -1;
    }

    // O Update.exe daquela raiz (o handle já aberto, para ler o código de saída depois).
    Process FindUpdater()
    {
        foreach (var p in Process.GetProcessesByName("Update"))
        {
            try
            {
                if (string.Equals(p.MainModule.FileName, updater, StringComparison.OrdinalIgnoreCase))
                {
                    var handle = p.Handle;
                    return p;
                }
            }
            catch { }
        }
        return null;
    }

    void OpenAfter()
    {
        if (openAfter.Length == 0) return;
        try { Process.Start(new ProcessStartInfo(openAfter) { UseShellExecute = true, WorkingDirectory = Path.GetDirectoryName(openAfter) }); } catch { }
        openAfter = "";
    }

    int Px(float v) { return (int)Math.Round(v * s); }

    // O ícone com os cantos arredondados (bordas suaves), feito uma vez só.
    static Bitmap RoundedFace(Bitmap source, int size, int radius)
    {
        if (source == null) return null;
        var bmp = new Bitmap(size, size);
        using (var g = Graphics.FromImage(bmp))
        using (var scaled = new Bitmap(source, size, size))
        using (var brush = new TextureBrush(scaled))
        using (var path = Rounded(new RectangleF(0, 0, size, size), radius))
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.FillPath(brush, path);
        }
        return bmp;
    }

    static long DirSize(DirectoryInfo dir)
    {
        long total = 0;
        try
        {
            foreach (var file in dir.GetFiles()) { try { total += file.Length; } catch { } }
            foreach (var sub in dir.GetDirectories()) total += DirSize(sub);
        }
        catch { }
        return total;
    }

    void Measure()
    {
        while (true)
        {
            try
            {
                double t = clock.Elapsed.TotalSeconds;
                if (extractedAt < 0)
                {
                    long done = Directory.Exists(extractDir) ? DirSize(new DirectoryInfo(extractDir)) : 0;
                    float part = (float)Math.Min(1.0, (double)done / totalBytes);
                    if (part >= 0.995f) extractedAt = t;
                    // Antes de extrair (fecha o app aberto, tira a versão antiga): anda até 10%.
                    float before = (float)(0.1 * (1 - Math.Exp(-t / 3.0)));
                    target = Math.Max(target, done > 0 ? 0.1f + 0.8f * part : before);
                }
                else target = Math.Max(target, (float)(0.9 + 0.09 * (1 - Math.Exp(-(t - extractedAt) / 1.5))));
            }
            catch { }
            Thread.Sleep(250);
        }
    }

    // No meio da tela principal, como a janela de início do app (o CenterScreen não segura).
    protected override void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        var area = Screen.PrimaryScreen.WorkingArea;
        Location = new Point(area.Left + (area.Width - Width) / 2, area.Top + (area.Height - Height) / 2);
    }

    void Tick()
    {
        double t = clock.Elapsed.TotalSeconds;
        if (followed != null && closeAt < 0 && !followed.IsAlive) closeAt = t + 0.3; // trocou: o app já está abrindo
        if (parent == null && updater.Length > 0 && closeAt < 0 && !failed)
        {
            // O Update.exe aparece logo depois dela (o app fecha e ele começa); sem ele em
            // 10 s, já terminou: abre o app, se for o caso, e some.
            if (Math.Floor(t * 4) != Math.Floor((t - 0.016) * 4)) parent = FindUpdater();
            if (parent == null && t > 10) { OpenAfter(); closeAt = t; }
        }
        if (closeAt < 0 && !failed && parent != null)
        {
            bool exited;
            try { exited = parent.HasExited; } catch { exited = true; }
            if (exited)
            {
                int code = 0;
                try { code = parent.ExitCode; } catch { }
                if (code == 0) { closeAt = t + 1.2; if (target >= 0) target = 1; OpenAfter(); } // o app abre nesse meio-tempo
                else { failed = true; Activate(); }
            }
        }
        if (t > 600 && closeAt < 0 && !failed) closeAt = t; // nunca fica pra sempre
        if (target >= 0) shown += (target - shown) * 0.12f; // anda suave até o medido
        if (closeAt >= 0 && t >= closeAt)
        {
            double fade = 1 - (t - closeAt) / 0.25;
            if (fade <= 0) { timer.Stop(); Close(); return; }
            Opacity = fade;
        }
        else if (Opacity < 1) Opacity = Math.Min(1, t / 0.15);
        Invalidate();
    }

    protected override void OnMouseDown(MouseEventArgs e)
    {
        base.OnMouseDown(e);
        if (failed) { Close(); return; }
        if (e.Button == MouseButtons.Left) { ReleaseCapture(); SendMessage(Handle, 0xA1, (IntPtr)2, IntPtr.Zero); }
    }

    static GraphicsPath Rounded(RectangleF r, float radius)
    {
        var path = new GraphicsPath();
        float d = Math.Min(radius * 2, Math.Min(r.Width, r.Height));
        path.AddArc(r.X, r.Y, d, d, 180, 90);
        path.AddArc(r.Right - d, r.Y, d, d, 270, 90);
        path.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
        path.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
        path.CloseFigure();
        return path;
    }

    // Brilho redondo e suave (como os radial-gradient do fundo da janela de início).
    static void Glow(Graphics g, RectangleF area, Color color)
    {
        using (var path = new GraphicsPath())
        {
            path.AddEllipse(area);
            using (var brush = new PathGradientBrush(path))
            {
                brush.CenterColor = color;
                brush.SurroundColors = new[] { Color.FromArgb(0, color) };
                g.FillPath(brush, path);
            }
        }
    }

    void Centered(Graphics g, string text, Font font, Color color, float y)
    {
        using (var brush = new SolidBrush(color))
        using (var format = new StringFormat { Alignment = StringAlignment.Center, Trimming = StringTrimming.EllipsisCharacter, FormatFlags = StringFormatFlags.NoWrap })
            g.DrawString(text, font, brush, new RectangleF(Px(12), y, ClientSize.Width - Px(24), font.GetHeight(g) + Px(4)), format);
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.InterpolationMode = InterpolationMode.HighQualityBicubic;
        g.PixelOffsetMode = PixelOffsetMode.HighQuality;
        g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
        float w = ClientSize.Width, h = ClientSize.Height;
        double t = clock.Elapsed.TotalSeconds;

        g.Clear(Bg);
        Glow(g, new RectangleF(-w * 0.9f, -h * 0.95f, w * 2.1f, h * 1.6f), Color.FromArgb(46, 122, 92, 255));
        Glow(g, new RectangleF(w * 0.15f, h * 0.55f, w * 1.9f, h * 1.2f), Color.FromArgb(28, 47, 194, 255));
        using (var border = new Pen(Color.FromArgb(20, 255, 255, 255), 1))
            g.DrawRectangle(border, 0, 0, w - 1, h - 1);

        // Ícone parado, num lugar fixo (o brilho embaixo dele é que pulsa), título, o que está
        // fazendo e a barra.
        int logoSize = Px(84);
        float top = (h - Px(176)) / 2f - Px(6);
        int logoX = ((int)w - logoSize) / 2, logoY = (int)Math.Round(top);
        var logoRect = new RectangleF(logoX, logoY, logoSize, logoSize);
        float pulse = (float)(0.5 - 0.5 * Math.Cos(2 * Math.PI * t / 2.4));
        for (int i = 4; i >= 1; i--)
        {
            var halo = RectangleF.Inflate(logoRect, Px(i * 3), Px(i * 3));
            halo.Offset(0, Px(8));
            using (var path = Rounded(halo, Px(22 + i * 3)))
            using (var brush = new SolidBrush(Color.FromArgb((int)(10 + 8 * pulse), 91, 108, 255)))
                g.FillPath(brush, path);
        }
        if (face != null) g.DrawImageUnscaled(face, logoX, logoY);

        float y = top + logoSize + Px(18);
        using (var title = new Font("Segoe UI", Px(17), FontStyle.Bold, GraphicsUnit.Pixel))
            Centered(g, "Web Screen Share", title, Ink, y);
        y += Px(28);
        using (var body = new Font("Segoe UI", Px(13), FontStyle.Regular, GraphicsUnit.Pixel))
        {
            if (failed) Centered(g, Texts.Failed, body, Bad, y);
            else
            {
                string what = version.Length > 0 ? string.Format(Texts.InstallingVersion, version) : Texts.Installing;
                Centered(g, target >= 0 ? what + " · " + (int)Math.Round(shown * 100) + "%" : what + "…", body, Muted, y);
            }
        }
        y += Px(20) + Px(12);

        if (failed)
        {
            using (var small = new Font("Segoe UI", Px(12), FontStyle.Regular, GraphicsUnit.Pixel))
                Centered(g, Texts.Close, small, Faint, y - Px(4));
        }
        else
        {
            var track = new RectangleF((w - Px(180)) / 2, y, Px(180), Px(4));
            using (var path = Rounded(track, track.Height / 2))
            using (var brush = new SolidBrush(Color.FromArgb(20, 255, 255, 255)))
                g.FillPath(brush, path);
            // Com o tamanho do app: o progresso. Sem: a parte que corre (35% da barra), com o
            // mesmo ease-in-out de 1,1 s da janela de início.
            RectangleF fill;
            if (target >= 0) fill = new RectangleF(track.X, track.Y, Math.Max(track.Height, track.Width * shown), track.Height);
            else
            {
                double p = (t % 1.1) / 1.1;
                double eased = p < 0.5 ? 2 * p * p : 1 - Math.Pow(-2 * p + 2, 2) / 2;
                float fillW = track.Width * 0.35f;
                fill = new RectangleF(track.X + (float)(-fillW + eased * fillW * 3.9), track.Y, fillW, track.Height);
            }
            var state = g.Save();
            using (var trackPath = Rounded(track, track.Height / 2)) g.SetClip(trackPath);
            using (var path = Rounded(fill, track.Height / 2))
            using (var brush = new LinearGradientBrush(new RectangleF(fill.X - 1, fill.Y, fill.Width + 2, fill.Height), Color.FromArgb(107, 72, 240), Color.FromArgb(26, 127, 191), LinearGradientMode.Horizontal))
            {
                var blend = new ColorBlend(3);
                blend.Colors = new[] { Color.FromArgb(107, 72, 240), Color.FromArgb(61, 94, 224), Color.FromArgb(26, 127, 191) };
                blend.Positions = new[] { 0f, 0.48f, 1f };
                brush.InterpolationColors = blend;
                g.FillPath(brush, path);
            }
            g.Restore(state);
        }

        if (version.Length > 0)
            using (var small = new Font("Segoe UI", Px(11), FontStyle.Regular, GraphicsUnit.Pixel))
                Centered(g, string.Format(Texts.Version, version), small, Faint, h - Px(18) - small.GetHeight(g));
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) { timer.Dispose(); if (logo != null) logo.Dispose(); if (face != null) face.Dispose(); }
        base.Dispose(disposing);
    }
}

// --swap <pid> <raiz> <versão> [<exe> [--hidden]]: troca a pasta current pela versão que o app
// deixou extraída em <raiz>\wss-staged\<versão> enquanto rodava (velopack.js). Espera o app
// fechar, renomeia as duas pastas, acerta a versão em Aplicativos instalados e, com o exe, abre
// o app (o novo, ou o de antes se não deu). Com --hidden (o Windows abriu o app com "começar na
// bandeja"), abre ele com --hidden de novo e a janela da instalação nunca aparece.
// Normalmente leva menos de um segundo; com alguém esperando, mostra a janela da instalação só
// se a troca passar de 1,5 s depois que o app fechou (ou se o app levar mais de 8 s para fechar).
// Não deu: volta a pasta antiga e, com alguém esperando, apaga o ready.json (o app abre e o
// Velopack aplica do jeito dele).
// Fechando o app sem ninguém esperando, não força nada: a troca fica para a próxima abertura.
static class Swap
{
    [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle, uint ms);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool QueryFullProcessImageName(IntPtr handle, int flags, StringBuilder name, ref int size);
    const uint Synchronize = 0x00100000, QueryLimited = 0x1000;
    const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\WebScreenShare"; // o id do pacote no Velopack

    static string log = "";
    static string oldDir;
    static readonly Stopwatch since = Stopwatch.StartNew();
    static long exitedAt = -1; // quando o app fechou (ms de since)

    static void Note(string message)
    {
        try { File.AppendAllText(log, DateTime.Now.ToString("yyyy-MM-ddTHH:mm:ss.fff") + " swap: " + message + Environment.NewLine); } catch { }
    }

    public static int Run(string[] args)
    {
        int pid = 0;
        if (args.Length > 1) int.TryParse(args[1], out pid);
        string root = args.Length > 2 ? args[2] : "";
        string version = args.Length > 3 ? args[3] : "";
        string exe = args.Length > 4 ? args[4] : "";
        bool hidden = args.Length > 5 && args[5] == "--hidden";
        bool restart = exe.Length > 0;
        log = Path.Combine(Path.Combine(root, "wss-staged"), "swap.log");
        int result = 1;
        var worker = new Thread(() =>
        {
            try { result = Locked(pid, root, version, restart); }
            catch (Exception e) { Note("falhou: " + e.Message); }
            if (restart)
            {
                try { Process.Start(new ProcessStartInfo(exe, hidden ? "--hidden" : "") { UseShellExecute = true, WorkingDirectory = Path.GetDirectoryName(exe) }); }
                catch (Exception e) { Note("não abriu o app: " + e.Message); }
            }
        });
        worker.Start();
        if (restart && !hidden && !Quick(worker))
        {
            var form = new InstallSplash(version, 0, "", 0);
            form.FollowThread(worker);
            Application.Run(form);
        }
        worker.Join();
        if (oldDir != null)
        {
            try { Directory.Delete(oldDir, true); }
            catch (Exception e) { Note("a pasta antiga ficou para depois: " + e.Message); }
        }
        return result;
    }

    // Terminou sem demorar: até 1,5 s depois que o app fechou, ou 8 s com ele ainda fechando.
    static bool Quick(Thread worker)
    {
        while (!worker.Join(50))
        {
            long exited = Interlocked.Read(ref exitedAt);
            long now = since.ElapsedMilliseconds;
            if (exited >= 0 ? now - exited > 1500 : now > 8000) return false;
        }
        return true;
    }

    // Uma troca por vez (o app fechando e outro abrindo logo em seguida).
    static int Locked(int pid, string root, string version, bool restart)
    {
        using (var mutex = new Mutex(false, @"Local\WebScreenShareSwap"))
        {
            try { mutex.WaitOne(120000); } catch (AbandonedMutexException) { }
            try { return Exchange(pid, root, version, restart); }
            finally { try { mutex.ReleaseMutex(); } catch { } }
        }
    }

    static int Exchange(int pid, string root, string version, bool restart)
    {
        var clock = Stopwatch.StartNew();
        string current = Path.Combine(root, "current");
        string staging = Path.Combine(root, "wss-staged");
        string staged = Path.Combine(staging, version);
        string ready = Path.Combine(staging, "ready.json");
        Note("começou (a " + version + ", app " + pid + (restart ? ", abrir depois" : "") + ")");
        WaitExit(pid, 60000);
        Interlocked.Exchange(ref exitedAt, since.ElapsedMilliseconds);
        if (!File.Exists(Path.Combine(staged, "sq.version")))
        {
            Note("a " + version + " não está preparada (já trocou?)");
            return 2;
        }
        long exited = clock.ElapsedMilliseconds;
        string old = Path.Combine(staging, "old-" + DateTime.Now.Ticks);
        // Os processos que o app abriu (GPU, janelas, o de relatório de falhas) saem um pouco
        // depois dele. Com alguém esperando, fecha na hora o que ainda roda de dentro da current,
        // como o Velopack (o app já fechou); só fechando o app, espera uns segundos.
        Exception last = null;
        bool moved = false, killed = false;
        int tries = 0;
        var wait = Stopwatch.StartNew();
        while (wait.ElapsedMilliseconds < 10000)
        {
            tries++;
            try { Directory.Move(current, old); moved = true; break; }
            catch (Exception e) { last = e; }
            if (restart && !killed) { KillUnder(current); killed = true; continue; }
            Thread.Sleep(100);
        }
        Note("o app fechou em " + exited + " ms; a versão de antes saiu em " + tries + " tentativa(s)" + (killed ? ", fechando o que sobrou dele" : ""));
        if (!moved)
        {
            Note("não deu para tirar a versão de antes: " + (last != null ? last.Message : "?"));
            if (restart) TryDelete(ready);
            return 3;
        }
        bool placed = false;
        wait.Restart();
        while (wait.ElapsedMilliseconds < 10000)
        {
            try { Directory.Move(staged, current); placed = true; break; }
            catch (Exception e) { last = e; }
            Thread.Sleep(150);
        }
        if (!placed)
        {
            Note("não deu para pôr a " + version + ": " + (last != null ? last.Message : "?"));
            for (int i = 0; i < 100 && !Directory.Exists(current); i++)
            {
                try { Directory.Move(old, current); } catch { Thread.Sleep(150); }
            }
            TryDelete(ready);
            return 4;
        }
        TryDelete(ready);
        oldDir = old;
        PlaceRootFiles(root, Path.Combine(current, "wss-root"));
        SetDisplayVersion(version);
        Note("trocou para a " + version + " em " + clock.ElapsedMilliseconds + " ms");
        return 0;
    }

    // O atalho da raiz da versão nova (velopack.js deixa em wss-root quando muda): vai para a
    // raiz, como o Velopack faz ao aplicar. Não deu: fica o de antes, que abre o app do mesmo jeito.
    static void PlaceRootFiles(string root, string dir)
    {
        if (!Directory.Exists(dir)) return;
        foreach (string file in Directory.GetFiles(dir))
        {
            string target = Path.Combine(root, Path.GetFileName(file));
            Exception last = null;
            for (int i = 0; i < 10; i++)
            {
                try { File.Copy(file, target, true); last = null; break; }
                catch (Exception e) { last = e; Thread.Sleep(100); }
            }
            Note(last == null ? Path.GetFileName(file) + " da raiz trocado" : Path.GetFileName(file) + " da raiz ficou o de antes: " + last.Message);
        }
        try { Directory.Delete(dir, true); }
        catch (Exception e) { Note("wss-root ficou na current: " + e.Message); }
    }

    static void WaitExit(int pid, uint ms)
    {
        if (pid <= 0) return;
        IntPtr handle = OpenProcess(Synchronize, false, pid);
        if (handle == IntPtr.Zero) return; // já fechou
        try { WaitForSingleObject(handle, ms); } finally { CloseHandle(handle); }
    }

    static string ImagePath(int pid)
    {
        IntPtr handle = OpenProcess(QueryLimited, false, pid);
        if (handle == IntPtr.Zero) return null;
        try
        {
            var name = new StringBuilder(1024);
            int size = name.Capacity;
            return QueryFullProcessImageName(handle, 0, name, ref size) ? name.ToString(0, size) : null;
        }
        finally { CloseHandle(handle); }
    }

    static void KillUnder(string dir)
    {
        string prefix = dir.TrimEnd('\\') + "\\";
        int self = Process.GetCurrentProcess().Id;
        foreach (var p in Process.GetProcesses())
        {
            try
            {
                if (p.Id == self) continue;
                string image = ImagePath(p.Id);
                if (image == null || !image.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) continue;
                Note("fechando " + image + " (" + p.Id + ")");
                p.Kill();
                p.WaitForExit(3000);
            }
            catch { }
        }
    }

    // Aplicativos instalados do Windows mostra a versão nova (o Velopack faz o mesmo ao aplicar).
    static void SetDisplayVersion(string version)
    {
        try
        {
            using (var key = Registry.CurrentUser.OpenSubKey(UninstallKey, true))
            {
                if (key == null) return;
                int dash = version.IndexOf('-');
                key.SetValue("DisplayVersion", dash > 0 ? version.Substring(0, dash) : version);
            }
        }
        catch (Exception e) { Note("versão em Aplicativos instalados: " + e.Message); }
    }

    static void TryDelete(string file)
    {
        try { File.Delete(file); } catch { }
    }
}
