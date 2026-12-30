# Bouton « DGI » collé à la fenêtre ETKA
#
# ETKA ne peut pas être modifié. Ce petit programme Windows affiche un bouton DGI au-dessus d'ETKA.
# Un clic lit à l'écran la fenêtre « Identification du véhicule » (reconnaissance de texte de Windows),
# remplit la fiche véhicule, puis cherche dans GBS par référence pièce ou par libellé
# (le script DGI du navigateur affiche les fiches, comme avec le bouton DGI d'ElsaPro).
#
# Installation : clic droit sur ce fichier -> « Exécuter avec PowerShell ».
# Désinstallation : clic droit sur le bouton -> « Désinstaller le bouton ».
# Base : copie de bouton-saga.ps1.

$Version = '0.1'
$ErrorActionPreference = 'Stop'
$Gbs = 'https://www.gbs-garantie.fr/worksheets'
$Libelle = 'DGI'
$Dossier = Join-Path $env:LOCALAPPDATA 'BoutonDGIETKA'
$Cible = Join-Path $Dossier 'bouton-etka.ps1'
$Raccourci = Join-Path ([Environment]::GetFolderPath('Startup')) 'Bouton DGI ETKA.lnk'
$Registre = 'HKCU:\Software\BoutonDGIETKA'
$PowerShellExe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'

Add-Type -AssemblyName System.Windows.Forms, System.Drawing

$CS = @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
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
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);

    public static string Titre(IntPtr h) {
        StringBuilder s = new StringBuilder(512);
        GetWindowText(h, s, 512);
        return s.ToString();
    }
    // Efface les traits longs (cadres des cases) pour que le texte soit mieux reconnu
    public static void EffacerCadres(Bitmap img) {
        BitmapData d = img.LockBits(new Rectangle(0, 0, img.Width, img.Height), ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
        int w = img.Width, h = img.Height;
        int[] px = new int[w * h];
        Marshal.Copy(d.Scan0, px, 0, px.Length);
        bool[] eff = new bool[px.Length];
        Marquer(px, eff, h, w, w, 1, 60);   // traits horizontaux
        Marquer(px, eff, w, h, 1, w, 24);   // traits verticaux
        for (int i = 0; i < px.Length; i++) if (eff[i]) px[i] = -1;
        Marshal.Copy(px, 0, d.Scan0, px.Length);
        img.UnlockBits(d);
    }
    static void Marquer(int[] px, bool[] eff, int lignes, int longueur, int pasLigne, int pas, int min) {
        for (int l = 0; l < lignes; l++) {
            int debut = 0;
            for (int i = 0; i <= longueur; i++) {
                bool sombre = false;
                if (i < longueur) {
                    int c = px[l * pasLigne + i * pas];
                    sombre = ((c >> 16 & 255) + (c >> 8 & 255) + (c & 255)) < 384;
                }
                if (!sombre) {
                    if (i - debut >= min) for (int k = debut; k < i; k++) eff[l * pasLigne + k * pas] = true;
                    debut = i + 1;
                }
            }
        }
    }
}

// Le bouton : ne prend jamais le focus (ETKA garde la ligne sélectionnée), reste au-dessus de ETKA
public class BoutonEtka : Form {
    public string Texte = "";
    public int DecalDroite = -1, DecalHaut = -1;   // position choisie par l'utilisateur (depuis le coin haut-droit de ETKA)
    public IntPtr Etka = IntPtr.Zero;
    public ContextMenuStrip MenuOptions;
    public Regex TitreEtka = new Regex(@"^\s*ETKA\b", RegexOptions.IgnoreCase);
    public event EventHandler Clic;
    public event EventHandler Deplace;
    bool appui, glisse;
    Point depart, origine;

    public BoutonEtka(string texte) {
        Texte = texte;
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        TopMost = true;
        BackColor = Color.FromArgb(208, 2, 27);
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
        using (Pen p = new Pen(Color.FromArgb(255, 190, 190))) e.Graphics.DrawRectangle(p, 0, 0, Width - 1, Height - 1);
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
                if (Etka != IntPtr.Zero && Fen.GetWindowRect(Etka, out r)) {
                    DecalDroite = Math.Max(0, r.Right - (Location.X + Width));
                    DecalHaut = Location.Y - r.Top;
                    if (Deplace != null) Deplace(this, EventArgs.Empty);
                }
            } else if (Clic != null) Clic(this, EventArgs.Empty);
        }
        base.OnMouseUp(e);
    }

    IntPtr FenetreEtka() {
        IntPtr fg = Fen.GetForegroundWindow();
        if (fg == IntPtr.Zero) return IntPtr.Zero;
        if (fg == Handle) return Etka;
        IntPtr racine = Fen.GetAncestor(fg, 3);   // GA_ROOTOWNER : la fenêtre principale d'une boîte de dialogue ETKA
        if (racine != IntPtr.Zero && TitreEtka.IsMatch(Fen.Titre(racine))) return racine;
        if (TitreEtka.IsMatch(Fen.Titre(fg))) return fg;
        return IntPtr.Zero;
    }
    // Appelé toutes les 150 ms : suit la fenêtre ETKA au premier plan, sinon se cache
    public void Suivre() {
        if (appui) return;
        if (MenuOptions != null && MenuOptions.Visible) {
            // menu ouvert : fermé si on clique ailleurs
            if (Control.MouseButtons != MouseButtons.None && !MenuOptions.Bounds.Contains(Cursor.Position)
                && !Bounds.Contains(Cursor.Position)) MenuOptions.Close();
            return;
        }
        IntPtr cible = FenetreEtka();
        if (cible == IntPtr.Zero || Fen.IsIconic(cible) || !Fen.IsWindowVisible(cible)) {
            if (Visible) Hide();
            return;
        }
        Etka = cible;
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
}
'@

function Journal([string]$m) {
    try {
        if (-not (Test-Path -LiteralPath $Dossier)) { New-Item -ItemType Directory -Force -Path $Dossier | Out-Null }
        Add-Content -LiteralPath (Join-Path $Dossier 'journal.txt') -Value ('{0:yyyy-MM-dd HH:mm:ss}  {1}' -f (Get-Date), $m) -Encoding UTF8
    } catch { }
}

# ---- Lecture de la fiche « Identification du véhicule » ----
function Normaliser([string]$s) {
    $d = $s.Normalize([Text.NormalizationForm]::FormD)
    return (($d -replace '\p{Mn}', '') -replace '[^A-Za-z0-9]', '').ToLowerInvariant()
}

# $mots : objets avec t (texte), x, y, w, h (position à l'écran)
function Lire-Fiche($mots) {
    $champs = [ordered]@{
        designation = '^designationdemodele$'; modele = '^modele$'; production = '^datedeproduction$'
        annee = '^anneedumodele$'; type = '^typedevente$'; vin = '^n.{0,2}dechassis$'
        moteur = '^codedidentificationmoteur$'; boite = '^codedidentificationboitedevitesses$'
    }
    $lignes = New-Object System.Collections.ArrayList
    foreach ($m in ($mots | Sort-Object { $_.y + $_.h / 2 })) {
        $c = $m.y + $m.h / 2
        $l = if ($lignes.Count) { $lignes[$lignes.Count - 1] } else { $null }
        if ($l -and [Math]::Abs($c - $l.c) -le 8) { [void]$l.mots.Add($m) }
        else { $n = @{ c = $c; mots = (New-Object System.Collections.ArrayList) }; [void]$n.mots.Add($m); [void]$lignes.Add($n) }
    }
    $trouves = @()
    foreach ($l in $lignes) {
        $r = @($l.mots | Sort-Object { $_.x })
        for ($i = 0; $i -lt $r.Count; $i++) {
            $cumul = ''
            for ($j = $i; $j -lt [Math]::Min($i + 8, $r.Count); $j++) {
                $cumul += Normaliser $r[$j].t
                foreach ($k in $champs.Keys) {
                    if ($cumul -match $champs[$k] -and $j + 1 -lt $r.Count) {
                        $v = @(); $fin = 0; $h = [Math]::Max(10, $r[$i].h)
                        for ($n = $j + 1; $n -lt $r.Count; $n++) {
                            if ($r[$n].t -match '^[\|\[\]_]+$') { continue }
                            if ($v.Count -and ($r[$n].x - $fin) -gt 3 * $h) { break }
                            $v += $r[$n]; $fin = $r[$n].x + $r[$n].w
                        }
                        if ($v.Count) {
                            $trouves += [pscustomobject]@{ k = $k; lx = $r[$i].x; vx = $v[0].x; h = $h
                                v = (($v | ForEach-Object { $_.t }) -join ' ').Trim(' ', '|', '[', ']') }
                        }
                    }
                }
            }
        }
    }
    # colonnes de la fiche, repérées avec les libellés qui n'existent que dans cette fenêtre
    $reperes = @($trouves | Where-Object { @('production', 'type', 'moteur', 'boite', 'vin') -contains $_.k })
    $f = @{}
    if ($reperes.Count) {
        $lx = @($reperes | ForEach-Object { $_.lx } | Sort-Object)[[int][Math]::Floor(($reperes.Count - 1) / 2)]
        $vx = @($reperes | ForEach-Object { $_.vx } | Sort-Object)[[int][Math]::Floor(($reperes.Count - 1) / 2)]
        foreach ($t in $trouves) {
            if (-not $f[$t.k] -and [Math]::Abs($t.lx - $lx) -le 3 * $t.h -and [Math]::Abs($t.vx - $vx) -le 3 * $t.h) { $f[$t.k] = $t.v }
        }
    }
    $vin = ([string]$f.vin).ToUpperInvariant() -replace '[^A-Z0-9]', '' -replace '[OQ]', '0' -replace 'I', '1'
    if ($vin.Length -ne 17) {
        $tout = (($mots | ForEach-Object { $_.t }) -join ' ').ToUpperInvariant()
        $m = [regex]::Match($tout, '\b(WAU|WUA|TRU|WA1|WVW|WVG|WV1|WV2|TMB|VSS)[A-Z0-9]{14}\b')
        if ($m.Success) { $vin = $m.Value -replace '[OQ]', '0' -replace 'I', '1' }
    }
    $f.vin = $vin
    return $f
}

# Même règle que la page Team Garantie (dgiMarques)
function Marques([string]$vin) {
    switch -Regex ($vin) {
        '^TMB' { return 'SKODA' }
        '^VSS' { return 'SEAT,CUPRA' }
        '^(WAU|WUA|TRU|WA1)' { return 'AUDI' }
        '^WV[12]' { return 'VU,VW' }
        default { return 'VW' }
    }
}

# Adresse comprise par le script DGI (#gbs=m=..&mo=..&mv=..&e=..&b=..&l=..&t=.. ou c=..)
function Adresse-Gbs($f, [string]$texte) {
    $vin = ([string]$f.vin).Trim().ToUpperInvariant()
    $mv = if ($vin.Length -eq 17) { $vin.Substring(6, 2) } else { '' }
    $type = ([string]$f.type).Trim().ToUpperInvariant()
    $p = [ordered]@{ m = (Marques $vin); mo = $(if ($type.Length -ge 2) { $type.Substring(0, 2) } else { $mv }); mv = $mv
        e = ([string]$f.moteur).Trim().ToUpperInvariant(); b = ([string]$f.boite).Trim().ToUpperInvariant(); l = [string]$f.designation }
    $texte = $texte.Trim()
    if ($texte -match '^(?=.*\d)[A-Za-z0-9]{4}$') { $p.c = $texte.ToUpperInvariant() } else { $p.t = $texte }
    $q = ($p.Keys | ForEach-Object { $_ + '=' + [Uri]::EscapeDataString([string]$p[$_]) }) -join '&'
    return "$Gbs#gbs=" + [Uri]::EscapeDataString($q)
}

# ---- Capture de la fenêtre ETKA et reconnaissance de texte Windows ----
function Attendre($operation, [Type]$type) {
    $asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    } | Select-Object -First 1
    $tache = $asTask.MakeGenericMethod($type).Invoke($null, @($operation))
    [void]$tache.Wait(-1)
    return $tache.Result
}

function Lire-Ecran([IntPtr]$etka) {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
    $null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]
    $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
    $moteur = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
    if (-not $moteur) { throw 'La reconnaissance de texte Windows n''est pas disponible (ajoutez le pack de langue français).' }
    $r = New-Object Fen+RECT
    if (-not [Fen]::GetWindowRect($etka, [ref]$r)) { throw 'fenêtre ETKA introuvable.' }
    $zone = [System.Drawing.Rectangle]::Intersect([System.Drawing.Rectangle]::FromLTRB($r.Left, $r.Top, $r.Right, $r.Bottom),
        [System.Windows.Forms.SystemInformation]::VirtualScreen)
    $echelle = [Math]::Min(2.0, [Windows.Media.Ocr.OcrEngine]::MaxImageDimension / [Math]::Max($zone.Width, $zone.Height))
    $image = New-Object System.Drawing.Bitmap($zone.Width, $zone.Height)
    $g = [System.Drawing.Graphics]::FromImage($image)
    $g.CopyFromScreen($zone.Location, [System.Drawing.Point]::Empty, $zone.Size)
    $g.Dispose()
    [Fen]::EffacerCadres($image)
    $grande = New-Object System.Drawing.Bitmap($image, [int]($zone.Width * $echelle), [int]($zone.Height * $echelle))
    $fichier = Join-Path $Dossier 'capture.png'
    $grande.Save($fichier, [System.Drawing.Imaging.ImageFormat]::Png)
    $image.Dispose(); $grande.Dispose()
    try {
        $sf = Attendre ([Windows.Storage.StorageFile]::GetFileFromPathAsync($fichier)) ([Windows.Storage.StorageFile])
        $flux = Attendre ($sf.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
        try {
            $dec = Attendre ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($flux)) ([Windows.Graphics.Imaging.BitmapDecoder])
            $bmp = Attendre ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
            $res = Attendre ($moteur.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
        } finally { $flux.Dispose() }
    } finally { Remove-Item -LiteralPath $fichier -Force -ErrorAction SilentlyContinue }
    foreach ($ligne in $res.Lines) {
        foreach ($w in $ligne.Words) {
            $b = $w.BoundingRect
            [pscustomobject]@{ t = $w.Text; x = $b.X / $echelle; y = $b.Y / $echelle; w = $b.Width / $echelle; h = $b.Height / $echelle }
        }
    }
}

# ---- La feuille : données véhicule + recherche ----
function Afficher-Feuille($f) {
    $form = New-Object System.Windows.Forms.Form
    $form.Text = 'DGI - ETKA'; $form.TopMost = $true; $form.StartPosition = 'CenterScreen'
    $form.FormBorderStyle = 'FixedDialog'; $form.MaximizeBox = $false
    $form.Font = New-Object System.Drawing.Font('Segoe UI', 9)
    $form.ClientSize = New-Object System.Drawing.Size(440, 372)
    $noms = [ordered]@{ vin = 'N° de châssis'; designation = 'Désignation de modèle'; modele = 'Modèle'; annee = 'Année du modèle'
        production = 'Date de production'; type = 'Type de vente'; moteur = 'Code moteur'; boite = 'Code boîte'
        reference = 'Référence pièce'; libellePiece = 'Libellé' }
    $cases = @{}; $y = 12
    foreach ($k in $noms.Keys) {
        if ($k -eq 'reference') { $y += 10 }
        $e = New-Object System.Windows.Forms.Label
        $e.Text = $noms[$k]; $e.SetBounds(12, $y + 3, 140, 20)
        $c = New-Object System.Windows.Forms.TextBox
        $c.SetBounds(156, $y, 272, 23); $c.Text = [string]$f[$k]
        $form.Controls.AddRange(@($e, $c)); $cases[$k] = $c; $y += 28
    }
    $chercher = {
        param([string]$champ)
        $texte = $cases[$champ].Text.Trim()
        if (-not $texte) { Message "Remplissez le champ « $($noms[$champ]) »."; return }
        $veh = @{}; foreach ($k in $cases.Keys) { $veh[$k] = $cases[$k].Text }
        Ouvrir (Adresse-Gbs $veh $texte)
    }
    $b1 = New-Object System.Windows.Forms.Button
    $b1.Text = 'Chercher par référence'; $b1.SetBounds(156, $y + 6, 134, 30); $b1.add_Click({ & $chercher 'reference' })
    $b2 = New-Object System.Windows.Forms.Button
    $b2.Text = 'Chercher par libellé'; $b2.SetBounds(294, $y + 6, 134, 30); $b2.add_Click({ & $chercher 'libellePiece' })
    $form.Controls.AddRange(@($b1, $b2)); $form.AcceptButton = $b1
    $form.add_Shown({ $form.Activate(); $cases.reference.Focus() })
    [void]$form.ShowDialog()
    $form.Dispose()
}

function Lancer-Agent {
    Start-Process -FilePath $PowerShellExe -WindowStyle Hidden -WorkingDirectory $Dossier `
        -ArgumentList @('-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', "`"$Cible`"", '-Agent')
}
# Demande au bouton déjà lancé de se fermer
function Arreter-Agent {
    try {
        $ev = [System.Threading.EventWaitHandle]::OpenExisting('Local\BoutonDGIETKA-quitter')
        [void]$ev.Set()
        Start-Sleep -Milliseconds 1500
    } catch { }
}
function Message([string]$texte, [string]$icone = 'Information') {
    [void][System.Windows.Forms.MessageBox]::Show($texte, 'Bouton DGI ETKA', 'OK', $icone)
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
        $l.Description = 'Bouton DGI sur ETKA'
        $l.Save()
        Lancer-Agent
        Journal "installé v$Version"
        Message ("Le bouton DGI est installé (v$Version).`n`nIl s'affiche en haut d'ETKA quand ETKA est au premier plan.`n" +
            "Dans ETKA, ouvrez « Identification du véhicule », puis cliquez sur DGI.")
    } catch {
        Journal "installation impossible : $($_.Exception.Message)"
        Message "Installation impossible : $($_.Exception.Message)" 'Error'
    }
}

function Desinstaller([bool]$demander = $true) {
    if ($demander) {
        $r = [System.Windows.Forms.MessageBox]::Show("Désinstaller le bouton « $Libelle » ?`nIl ne s'affichera plus sur ETKA.", 'Bouton DGI ETKA', 'YesNo', 'Question')
        if ($r -ne 'Yes') { return $false }
    }
    try { Remove-Item -LiteralPath $Raccourci -Force -ErrorAction SilentlyContinue } catch { }
    try { Remove-Item -Path $Registre -Recurse -Force -ErrorAction SilentlyContinue } catch { }
    return $true
}

function Ouvrir([string]$url) {
    try { [void][Fen]::AllowSetForegroundWindow(-1) } catch { }
    Start-Process $url
}

function Agent {
    # un seul bouton à la fois
    $mutex = New-Object System.Threading.Mutex($false, 'Local\BoutonDGIETKA')
    $acquis = $false
    try { $acquis = $mutex.WaitOne(8000) } catch [System.Threading.AbandonedMutexException] { $acquis = $true }
    if (-not $acquis) { return }
    $quitter = New-Object System.Threading.EventWaitHandle($false, [System.Threading.EventResetMode]::AutoReset, 'Local\BoutonDGIETKA-quitter')
    $script:supprimer = $false
    try {
        Add-Type -TypeDefinition $CS -ReferencedAssemblies System.Windows.Forms, System.Drawing
        [void][Fen]::SetProcessDPIAware()
        [System.Windows.Forms.Application]::EnableVisualStyles()
        $ctx = New-Object System.Windows.Forms.ApplicationContext
        $b = New-Object BoutonEtka($Libelle)
        try {
            $p = Get-ItemProperty -Path $Registre -ErrorAction Stop
            if ($null -ne $p.DecalDroite) { $b.DecalDroite = [int]$p.DecalDroite; $b.DecalHaut = [int]$p.DecalHaut }
        } catch { }

        $fin = { param([bool]$supprimer) $script:supprimer = $supprimer; $timer.Stop(); $b.Hide(); $ctx.ExitThread() }
        $menu = New-Object System.Windows.Forms.ContextMenuStrip
        $mVide = $menu.Items.Add('Ouvrir la feuille vide')
        $mVide.add_Click({ try { Afficher-Feuille @{} } catch { Journal "menu : $($_.Exception.Message)" } })
        $mFermer = $menu.Items.Add("Fermer le bouton (jusqu'au prochain démarrage de Windows)")
        $mFermer.add_Click({ & $fin $false })
        $mDes = $menu.Items.Add('Désinstaller le bouton')
        $mDes.add_Click({ if (Desinstaller $true) { & $fin $true } })
        $b.ContextMenuStrip = $menu
        $b.MenuOptions = $menu

        $b.add_Clic({
            try {
                $b.Texte = 'Lecture…'; $b.Ajuster(); $b.Refresh()
                $f = @{}
                try { $f = Lire-Fiche @(Lire-Ecran $b.Etka) }
                catch { Journal "lecture : $($_.Exception.Message)"; Message "Lecture impossible : $($_.Exception.Message)" 'Warning' }
                if (-not $f.vin) { Message 'Véhicule non lu. Ouvrez « Identification du véhicule » dans ETKA et recommencez, ou saisissez les données.' }
                Afficher-Feuille $f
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
            } catch { Journal "suivi : $($_.Exception.Message)" }
        })
        Journal "démarré v$Version"
        $timer.Start()
        [System.Windows.Forms.Application]::Run($ctx)
        $b.Dispose()
    } catch {
        Journal "arrêt sur erreur : $($_.Exception.Message)"
        Message "Le bouton DGI s'est arrêté : $($_.Exception.Message)" 'Error'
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
elseif ($args -contains '-Desinstaller') { Arreter-Agent; [void](Desinstaller $false); try { Remove-Item -LiteralPath $Dossier -Recurse -Force } catch { }; Message 'Le bouton DGI est désinstallé.' }
else { Installer }
