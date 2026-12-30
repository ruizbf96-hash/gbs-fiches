# Bouton « Fiche critère · Circulaire » collé à la fenêtre SAGA/2
#
# SAGA/2 est une application Java : on ne peut rien y ajouter. Ce petit programme Windows affiche un bouton
# au-dessus de la barre de titre de SAGA/2, tant que SAGA est au premier plan. Un clic copie la ligne
# sélectionnée dans SAGA (Ctrl+C) et ouvre la page « Fiche critère » dans le navigateur avec le code trouvé.
#
# Installation : clic droit sur ce fichier -> « Exécuter avec PowerShell ».
#   (ou, plus simple : double-clic sur installer-bouton-saga.cmd, qui le fait tout seul)
#   Le fichier est copié dans %LOCALAPPDATA%\BoutonSAGA et démarre ensuite tout seul avec Windows.
# Désinstallation : clic droit sur le bouton -> « Désinstaller le bouton ».

$Version = '1.0'
$ErrorActionPreference = 'Stop'
$Page = 'https://ruizbf96-hash.github.io/gbs-fiches/fiche-critere.html'
$ScriptUrl = 'https://ruizbf96-hash.github.io/gbs-fiches/bouton-saga.ps1'
$Libelle = 'Fiche critère · Circulaire'
$Dossier = Join-Path $env:LOCALAPPDATA 'BoutonSAGA'
$Cible = Join-Path $Dossier 'bouton-saga.ps1'
$Raccourci = Join-Path ([Environment]::GetFolderPath('Startup')) 'Bouton SAGA.lnk'
$Registre = 'HKCU:\Software\BoutonSAGA'
$RaccourciBureau = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Fiche critère.lnk'
$PowerShellExe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'

Add-Type -AssemblyName System.Windows.Forms, System.Drawing

$CS = @'
using System;
using System.Drawing;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Runtime.InteropServices;
using System.Windows.Forms;

public static class Fen {
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(int processId);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint flags);
    [DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber();
    [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint type);
    [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);

    public static string Titre(IntPtr h) {
        StringBuilder s = new StringBuilder(512);
        GetWindowText(h, s, 512);
        return s.ToString();
    }
    static void Touche(byte vk, bool relache) {
        keybd_event(vk, (byte)MapVirtualKey(vk, 0), relache ? 2u : 0u, UIntPtr.Zero);
    }
    // Ctrl+C dans la fenêtre au premier plan (SAGA)
    public static void CtrlC() {
        Touche(0x11, false); Touche(0x43, false); Touche(0x43, true); Touche(0x11, true);
    }
}

// Le bouton : ne prend jamais le focus (SAGA garde la ligne sélectionnée), reste au-dessus de SAGA
public class BoutonSaga : Form {
    public string Texte = "";
    public bool MajDispo;
    public string VersionDistante;
    public byte[] ContenuMaj;
    public int DecalDroite = -1, DecalHaut = -1;   // position choisie par l'utilisateur (depuis le coin haut-droit de SAGA)
    public IntPtr Saga = IntPtr.Zero;
    public ContextMenuStrip MenuOptions;
    public Regex TitreSaga = new Regex(@"^\s*SAGA\s*/\s*2", RegexOptions.IgnoreCase);
    public event EventHandler Clic;
    public event EventHandler Deplace;
    bool appui, glisse;
    Point depart, origine;

    public BoutonSaga(string texte) {
        Texte = texte;
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        TopMost = true;
        BackColor = Color.FromArgb(27, 74, 138);
        ForeColor = Color.White;
        Font = new Font("Segoe UI", 9f, FontStyle.Bold);
        Cursor = Cursors.Hand;
        DoubleBuffered = true;
        Location = new Point(-2000, -2000);
        Ajuster();
    }
    protected override bool ShowWithoutActivation { get { return true; } }
    protected override CreateParams CreateParams {
        get {
            CreateParams cp = base.CreateParams;
            cp.ExStyle |= 0x08000000 | 0x00000080;   // WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW
            return cp;
        }
    }
    protected override void WndProc(ref Message m) {
        if (m.Msg == 0x0021) { m.Result = (IntPtr)3; return; }   // WM_MOUSEACTIVATE -> MA_NOACTIVATE
        base.WndProc(ref m);
    }
    public void Ajuster() {
        Size = new Size(TextRenderer.MeasureText(Texte, Font).Width + 26, 24);
        Invalidate();
    }
    protected override void OnPaint(PaintEventArgs e) {
        TextRenderer.DrawText(e.Graphics, Texte, Font, ClientRectangle, ForeColor,
            TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine);
        using (Pen p = new Pen(Color.FromArgb(160, 190, 230))) e.Graphics.DrawRectangle(p, 0, 0, Width - 1, Height - 1);
        if (MajDispo) using (SolidBrush b = new SolidBrush(Color.Orange)) e.Graphics.FillEllipse(b, Width - 10, 3, 7, 7);
    }
    protected override void OnMouseDown(MouseEventArgs e) {
        if (e.Button == MouseButtons.Left) { appui = true; glisse = false; depart = Cursor.Position; origine = Location; }
        base.OnMouseDown(e);
    }
    protected override void OnMouseMove(MouseEventArgs e) {
        if (appui) {
            Point p = Cursor.Position;
            int dx = p.X - depart.X, dy = p.Y - depart.Y;
            if (!glisse && Math.Abs(dx) + Math.Abs(dy) > 5) glisse = true;
            if (glisse) Location = new Point(origine.X + dx, origine.Y + dy);
        }
        base.OnMouseMove(e);
    }
    protected override void OnMouseUp(MouseEventArgs e) {
        if (e.Button == MouseButtons.Left && appui) {
            appui = false;
            if (glisse) {
                Fen.RECT r;
                if (Saga != IntPtr.Zero && Fen.GetWindowRect(Saga, out r)) {
                    DecalDroite = Math.Max(0, r.Right - (Location.X + Width));
                    DecalHaut = Location.Y - r.Top;
                    if (Deplace != null) Deplace(this, EventArgs.Empty);
                }
            } else if (Clic != null) Clic(this, EventArgs.Empty);
        }
        base.OnMouseUp(e);
    }

    IntPtr FenetreSaga() {
        IntPtr fg = Fen.GetForegroundWindow();
        if (fg == IntPtr.Zero) return IntPtr.Zero;
        if (fg == Handle) return Saga;
        IntPtr racine = Fen.GetAncestor(fg, 3);   // GA_ROOTOWNER : la fenêtre principale d'une boîte de dialogue SAGA
        if (racine != IntPtr.Zero && TitreSaga.IsMatch(Fen.Titre(racine))) return racine;
        if (TitreSaga.IsMatch(Fen.Titre(fg))) return fg;
        return IntPtr.Zero;
    }
    // Appelé toutes les 150 ms : suit la fenêtre SAGA/2 au premier plan, sinon se cache
    public void Suivre() {
        if (appui) return;
        if (MenuOptions != null && MenuOptions.Visible) {
            // menu ouvert : fermé si on clique ailleurs
            if (Control.MouseButtons != MouseButtons.None && !MenuOptions.Bounds.Contains(Cursor.Position)
                && !Bounds.Contains(Cursor.Position)) MenuOptions.Close();
            return;
        }
        IntPtr cible = FenetreSaga();
        if (cible == IntPtr.Zero || Fen.IsIconic(cible) || !Fen.IsWindowVisible(cible)) {
            if (Visible) Hide();
            return;
        }
        Saga = cible;
        Fen.RECT r;
        if (!Fen.GetWindowRect(cible, out r)) return;
        bool max = Fen.IsZoomed(cible);
        int x, y;
        if (DecalDroite >= 0) {
            x = r.Right - DecalDroite - Width;
            y = r.Top + DecalHaut;
        } else {
            // à gauche des boutons Réduire / Agrandir / Fermer de la barre de titre
            x = r.Right - (max ? 8 : 7) - 150 - Width;
            y = r.Top + (max ? 8 : 0) + 4;
        }
        x = Math.Max(x, r.Left + 4);
        Point p = new Point(x, y);
        if (Location != p) Location = p;
        if (!Visible) Show();
    }
    // Vérifie s'il existe une version plus récente (sans bloquer le bouton)
    public void VerifierMaj(string url, string versionLocale) {
        System.Threading.ThreadPool.QueueUserWorkItem(delegate {
            try {
                ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
                using (WebClient wc = new WebClient()) {
                    wc.UseDefaultCredentials = true;
                    if (wc.Proxy != null) wc.Proxy.Credentials = CredentialCache.DefaultNetworkCredentials;
                    byte[] d = wc.DownloadData(url + "?t=" + DateTime.Now.Ticks);
                    Match m = Regex.Match(Encoding.UTF8.GetString(d), @"\$Version\s*=\s*'([\d.]+)'");
                    if (m.Success && new Version(m.Groups[1].Value) > new Version(versionLocale)) {
                        ContenuMaj = d;
                        VersionDistante = m.Groups[1].Value;
                        MajDispo = true;
                        BeginInvoke((MethodInvoker)Invalidate);
                    }
                }
            } catch (Exception) { }
        });
    }
}
'@

function Journal([string]$m) {
    try {
        if (-not (Test-Path -LiteralPath $Dossier)) { New-Item -ItemType Directory -Force -Path $Dossier | Out-Null }
        Add-Content -LiteralPath (Join-Path $Dossier 'journal.txt') -Value ('{0:yyyy-MM-dd HH:mm:ss}  {1}' -f (Get-Date), $m) -Encoding UTF8
    } catch { }
}

# Même lecture que la page : « 995A_93W5 », ou ligne copiée dans SAGA (cellules séparées par des tabulations)
function Extraire-Code([string]$texte) {
    if (-not $texte) { return '' }
    $t = $texte.ToUpperInvariant()
    $m = [regex]::Match($t, '(?<![A-Z0-9])(?=[A-Z]*\d)[A-Z0-9]{3,8}_[A-Z0-9]{2,8}(?![A-Z0-9])')
    if ($m.Success) { return $m.Value }
    foreach ($ligne in ($t -split "\r?\n")) {
        $c = @($ligne -split "`t" | ForEach-Object { $_.Trim() })
        for ($i = 0; $i -lt $c.Count - 1; $i++) {
            if ($c[$i] -cmatch '^(?=[A-Z]*\d)[A-Z0-9]{3,8}$' -and $c[$i + 1] -cmatch '^[A-Z0-9]{2,8}$') { return $c[$i] + '_' + $c[$i + 1] }
        }
    }
    return ''
}

function Lancer-Agent {
    Start-Process -FilePath $PowerShellExe -WindowStyle Hidden -WorkingDirectory $Dossier `
        -ArgumentList @('-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', "`"$Cible`"", '-Agent')
}
# Demande au bouton déjà lancé de se fermer
function Arreter-Agent {
    try {
        $ev = [System.Threading.EventWaitHandle]::OpenExisting('Local\BoutonSAGA-quitter')
        [void]$ev.Set()
        Start-Sleep -Milliseconds 1500
    } catch { }
}
function Message([string]$texte, [string]$icone = 'Information') {
    [void][System.Windows.Forms.MessageBox]::Show($texte, 'Bouton SAGA', 'OK', $icone)
}

function Installer {
    try {
        $source = $PSCommandPath
        if (-not $source) { throw 'lancez ce fichier par un clic droit -> « Exécuter avec PowerShell ».' }
        New-Item -ItemType Directory -Force -Path $Dossier | Out-Null
        Arreter-Agent
        if ((Resolve-Path -LiteralPath $source).Path -ne $Cible) { Copy-Item -LiteralPath $source -Destination $Cible -Force }
        try { Unblock-File -LiteralPath $Cible } catch { }
        # démarrage avec Windows
        $ws = New-Object -ComObject WScript.Shell
        $l = $ws.CreateShortcut($Raccourci)
        $l.TargetPath = $PowerShellExe
        $l.Arguments = "-NoProfile -STA -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$Cible`" -Agent"
        $l.WorkingDirectory = $Dossier
        $l.WindowStyle = 7
        $l.Description = 'Bouton Fiche critère / Circulaire sur SAGA/2'
        $l.Save()
        # raccourci clavier Ctrl+Alt+F sur le Bureau (seconde façon d'ouvrir la fiche)
        try {
            $r = $ws.CreateShortcut($RaccourciBureau)
            $r.TargetPath = Join-Path $env:SystemRoot 'explorer.exe'
            $r.Arguments = $Page
            $r.Hotkey = 'CTRL+ALT+F'
            $r.Save()
        } catch { Journal "raccourci Bureau : $($_.Exception.Message)" }
        Lancer-Agent
        Journal "installé v$Version"
        Message ("Le bouton « $Libelle » est installé (v$Version).`n`n" +
            "Il s'affiche en haut de la fenêtre SAGA/2 quand SAGA est au premier plan, et démarre tout seul avec Windows.`n`n" +
            "Dans SAGA (onglet Critères) : cliquez sur la ligne du critère, puis sur le bouton.`n" +
            "Vous pouvez le faire glisser pour le placer ailleurs. Clic droit : options.")
        try { Start-Process ($Page + '?bouton=1') } catch { Journal "page : $($_.Exception.Message)" }
    } catch {
        Journal "installation impossible : $($_.Exception.Message)"
        Message ("Installation impossible : $($_.Exception.Message)`n`n" +
            "Utilisez à la place le raccourci Ctrl+Alt+F décrit sur la page « Fiche critère ».") 'Error'
    }
}

function Desinstaller([bool]$demander = $true) {
    if ($demander) {
        $r = [System.Windows.Forms.MessageBox]::Show("Désinstaller le bouton « $Libelle » ?`nIl ne s'affichera plus sur SAGA/2.", 'Bouton SAGA', 'YesNo', 'Question')
        if ($r -ne 'Yes') { return $false }
    }
    try { Remove-Item -LiteralPath $Raccourci -Force -ErrorAction SilentlyContinue } catch { }
    try { Remove-Item -LiteralPath $RaccourciBureau -Force -ErrorAction SilentlyContinue } catch { }
    try { Remove-Item -Path $Registre -Recurse -Force -ErrorAction SilentlyContinue } catch { }
    return $true
}

# Ctrl+C dans SAGA, puis lecture du code dans le presse-papiers ('' si rien n'a été copié)
function Copier-Depuis-Saga([IntPtr]$saga) {
    $avant = [Fen]::GetClipboardSequenceNumber()
    if ($saga -ne [IntPtr]::Zero -and [Fen]::GetForegroundWindow() -ne $saga) {
        [void][Fen]::SetForegroundWindow($saga)
        Start-Sleep -Milliseconds 150
    }
    [Fen]::CtrlC()
    $t0 = [DateTime]::Now
    while ([Fen]::GetClipboardSequenceNumber() -eq $avant -and ([DateTime]::Now - $t0).TotalMilliseconds -lt 1500) { Start-Sleep -Milliseconds 50 }
    if ([Fen]::GetClipboardSequenceNumber() -eq $avant) { return '' }
    for ($i = 0; $i -lt 10; $i++) {
        try { return (Extraire-Code ([System.Windows.Forms.Clipboard]::GetText())) } catch { Start-Sleep -Milliseconds 100 }
    }
    return ''
}

function Ouvrir([string]$url) {
    try { [void][Fen]::AllowSetForegroundWindow(-1) } catch { }
    Start-Process $url
}

function Agent {
    # un seul bouton à la fois
    $mutex = New-Object System.Threading.Mutex($false, 'Local\BoutonSAGA')
    $acquis = $false
    try { $acquis = $mutex.WaitOne(8000) } catch [System.Threading.AbandonedMutexException] { $acquis = $true }
    if (-not $acquis) { return }
    $quitter = New-Object System.Threading.EventWaitHandle($false, [System.Threading.EventResetMode]::AutoReset, 'Local\BoutonSAGA-quitter')
    $script:supprimer = $false
    try {
        Add-Type -TypeDefinition $CS -ReferencedAssemblies System.Windows.Forms, System.Drawing
        [System.Windows.Forms.Application]::EnableVisualStyles()
        $ctx = New-Object System.Windows.Forms.ApplicationContext
        $b = New-Object BoutonSaga($Libelle)
        try {
            $p = Get-ItemProperty -Path $Registre -ErrorAction Stop
            if ($null -ne $p.DecalDroite) { $b.DecalDroite = [int]$p.DecalDroite; $b.DecalHaut = [int]$p.DecalHaut }
        } catch { }

        $tip = New-Object System.Windows.Forms.ToolTip
        $tip.ShowAlways = $true
        $tip.SetToolTip($b, "Dans SAGA, cliquez sur la ligne du critère puis sur ce bouton : la fiche s'ouvre dans le navigateur.`n" +
            "Sans ligne sélectionnée : recherche d'une circulaire (n° ou mots).`nGlisser : déplacer le bouton.  Clic droit : options.")

        $fin = { param([bool]$supprimer) $script:supprimer = $supprimer; $timer.Stop(); $b.Hide(); $ctx.ExitThread() }

        $menu = New-Object System.Windows.Forms.ContextMenuStrip
        $mTitre = $menu.Items.Add("Bouton SAGA v$Version"); $mTitre.Enabled = $false
        [void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
        $mVide = $menu.Items.Add('Ouvrir la recherche (sans ligne SAGA)')
        $mVide.add_Click({ try { Ouvrir ($Page + '?saga=vide') } catch { Journal "menu : $($_.Exception.Message)" } })
        $mPlace = $menu.Items.Add('Remettre le bouton à sa place')
        $mPlace.add_Click({
            $b.DecalDroite = -1; $b.DecalHaut = -1
            try { Remove-ItemProperty -Path $Registre -Name DecalDroite, DecalHaut -ErrorAction SilentlyContinue } catch { }
        })
        $mMaj = $menu.Items.Add('Mettre à jour')
        $mMaj.Visible = $false
        $mMaj.add_Click({
            try {
                [System.IO.File]::WriteAllBytes($Cible, $b.ContenuMaj)
                Journal "mise à jour v$Version -> v$($b.VersionDistante)"
                Lancer-Agent
                & $fin $false
            } catch { Journal "mise à jour : $($_.Exception.Message)"; Message "Mise à jour impossible : $($_.Exception.Message)" 'Error' }
        })
        [void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
        $mFermer = $menu.Items.Add("Fermer le bouton (jusqu'au prochain démarrage de Windows)")
        $mFermer.add_Click({ & $fin $false })
        $mDes = $menu.Items.Add('Désinstaller le bouton')
        $mDes.add_Click({ if (Desinstaller $true) { & $fin $true } })
        $b.ContextMenuStrip = $menu
        $b.MenuOptions = $menu

        $b.add_Clic({
            try {
                $b.Texte = 'Lecture…'; $b.Ajuster(); $b.Refresh()
                $code = Copier-Depuis-Saga $b.Saga
                if ($code) { Ouvrir ($Page + '?saga=1&q=' + [Uri]::EscapeDataString($code)) } else { Ouvrir ($Page + '?saga=vide') }
                Journal ('clic : ' + $(if ($code) { $code } else { 'aucune ligne copiée' }))
            } catch { Journal "clic : $($_.Exception.Message)" }
            finally { $b.Texte = $Libelle; $b.Ajuster() }
        })
        $b.add_Deplace({
            try {
                if (-not (Test-Path $Registre)) { New-Item -Path $Registre | Out-Null }
                Set-ItemProperty -Path $Registre -Name DecalDroite -Value $b.DecalDroite
                Set-ItemProperty -Path $Registre -Name DecalHaut -Value $b.DecalHaut
            } catch { }
        })

        $timer = New-Object System.Windows.Forms.Timer
        $timer.Interval = 150
        $timer.add_Tick({
            try {
                if ($quitter.WaitOne(0)) { & $fin $false; return }
                $b.Suivre()
                if ($b.VersionDistante -and -not $mMaj.Visible) { $mMaj.Text = "Installer la mise à jour (v$($b.VersionDistante))"; $mMaj.Visible = $true }
            } catch { Journal "suivi : $($_.Exception.Message)" }
        })
        $verif = New-Object System.Windows.Forms.Timer
        $verif.Interval = 12 * 3600 * 1000
        $verif.add_Tick({ $b.VerifierMaj($ScriptUrl, $Version) })

        Journal "démarré v$Version"
        $timer.Start()
        $verif.Start()
        $b.VerifierMaj($ScriptUrl, $Version)
        [System.Windows.Forms.Application]::Run($ctx)
        $verif.Stop()
        $b.Dispose()
    } catch {
        Journal "arrêt sur erreur : $($_.Exception.Message)"
    } finally {
        try { $mutex.ReleaseMutex() } catch { }
    }
    if ($script:supprimer) {
        Journal 'désinstallé'
        Start-Sleep -Milliseconds 300
        try { Remove-Item -LiteralPath $Dossier -Recurse -Force -ErrorAction SilentlyContinue } catch { }
    }
}

if ($args -contains '-Agent') { Agent }
elseif ($args -contains '-Desinstaller') { Arreter-Agent; [void](Desinstaller $false); try { Remove-Item -LiteralPath $Dossier -Recurse -Force } catch { }; Message 'Le bouton SAGA est désinstallé.' }
else { Installer }
