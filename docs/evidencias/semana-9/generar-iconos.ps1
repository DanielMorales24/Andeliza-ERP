# Genera los íconos de la PWA, el favicon y la imagen Open Graph a partir de public/img/logo.png.
# Sin dependencias: System.Drawing de .NET Framework (Windows PowerShell 5.1).
#   - El símbolo (la "A" con la barra de crecimiento) es la parte de arriba del logo (filas 0 a 620).
#   - Se conserva el color original del logo (tinta casi negra sobre blanco): el ícono es de Andeliza y
#     queda neutro con cualquier paleta de negocio; el color de cada negocio va en theme_color del manifiesto.
param([string]$Raiz = (Get-Location).Path)

Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;

public static class Iconos {
  static readonly Color Tinta = Color.FromArgb(255, 17, 17, 17);

  static Bitmap A32(string ruta) {
    using (var original = new Bitmap(ruta)) {
      var b = new Bitmap(original.Width, original.Height, PixelFormat.Format32bppArgb);
      using (var g = Graphics.FromImage(b)) { g.Clear(Color.White); g.DrawImage(original, 0, 0, original.Width, original.Height); }
      return b;
    }
  }

  // Recorta la parte oscura entre las filas y0 y y1 y la devuelve como máscara: tinta con transparencia
  // proporcional a lo oscuro del píxel (conserva el suavizado de los bordes).
  public static Bitmap Mascara(string ruta, int y0, int y1) {
    using (var src = A32(ruta)) {
      var rect = new Rectangle(0, 0, src.Width, src.Height);
      var datos = src.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
      var px = new byte[datos.Stride * src.Height];
      Marshal.Copy(datos.Scan0, px, 0, px.Length);
      src.UnlockBits(datos);
      int minX = int.MaxValue, minY = int.MaxValue, maxX = -1, maxY = -1;
      for (int y = y0; y < Math.Min(y1, src.Height); y++)
        for (int x = 0; x < src.Width; x++) {
          int i = y * datos.Stride + x * 4;
          int lum = (px[i] + px[i + 1] + px[i + 2]) / 3;
          if (lum < 200) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
        }
      int w = maxX - minX + 1, h = maxY - minY + 1;
      var m = new Bitmap(w, h, PixelFormat.Format32bppArgb);
      var dm = m.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
      var salida = new byte[dm.Stride * h];
      for (int y = 0; y < h; y++)
        for (int x = 0; x < w; x++) {
          int i = (y + minY) * datos.Stride + (x + minX) * 4;
          int lum = (px[i] + px[i + 1] + px[i + 2]) / 3;
          int o = y * dm.Stride + x * 4;
          // Lo oscuro (< 60) es trazo sólido y lo claro (> 235) es fondo; en medio, el suavizado del borde
          int alfa = lum <= 60 ? 255 : (lum >= 235 ? 0 : (235 - lum) * 255 / 175);
          salida[o] = Tinta.B; salida[o + 1] = Tinta.G; salida[o + 2] = Tinta.R; salida[o + 3] = (byte)alfa;
        }
      Marshal.Copy(salida, 0, dm.Scan0, salida.Length);
      m.UnlockBits(dm);
      Console.WriteLine("  recorte " + w + "x" + h + " desde (" + minX + "," + minY + ")");
      return m;
    }
  }

  static GraphicsPath Redondeado(float x, float y, float w, float h, float r) {
    var p = new GraphicsPath();
    p.AddArc(x, y, 2 * r, 2 * r, 180, 90); p.AddArc(x + w - 2 * r, y, 2 * r, 2 * r, 270, 90);
    p.AddArc(x + w - 2 * r, y + h - 2 * r, 2 * r, 2 * r, 0, 90); p.AddArc(x, y + h - 2 * r, 2 * r, 2 * r, 90, 90);
    p.CloseFigure(); return p;
  }

  // Lienzo w x h con fondo blanco (completo o redondeado) y la máscara centrada, sin pasar de "fraccion" del ancho ni del alto
  public static Bitmap Componer(Bitmap mascara, int w, int h, double fraccion, bool redondeado) {
    var b = new Bitmap(w, h, PixelFormat.Format32bppArgb);
    using (var g = Graphics.FromImage(b)) {
      g.SmoothingMode = SmoothingMode.AntiAlias; g.InterpolationMode = InterpolationMode.HighQualityBicubic;
      g.PixelOffsetMode = PixelOffsetMode.HighQuality; g.CompositingQuality = CompositingQuality.HighQuality;
      g.Clear(Color.Transparent);
      if (redondeado) using (var p = Redondeado(0, 0, w, h, Math.Min(w, h) * 0.22f)) g.FillPath(Brushes.White, p);
      else g.Clear(Color.White);
      double escala = Math.Min(w * fraccion / mascara.Width, h * fraccion / mascara.Height);
      int dw = (int)Math.Round(mascara.Width * escala), dh = (int)Math.Round(mascara.Height * escala);
      using (var atributos = new ImageAttributes()) {
        atributos.SetWrapMode(WrapMode.TileFlipXY);   // sin halo en los bordes al reducir
        g.DrawImage(mascara, new Rectangle((w - dw) / 2, (h - dh) / 2, dw, dh), 0, 0, mascara.Width, mascara.Height, GraphicsUnit.Pixel, atributos);
      }
    }
    return b;
  }

  public static void Guardar(Bitmap b, string ruta) { b.Save(ruta, ImageFormat.Png); Console.WriteLine("  " + ruta + " (" + b.Width + "x" + b.Height + ")"); }

  // .ico con imágenes PNG dentro (formato que aceptan todos los navegadores actuales)
  public static void Ico(Bitmap[] imagenes, string ruta) {
    var pngs = new byte[imagenes.Length][];
    for (int i = 0; i < imagenes.Length; i++) using (var ms = new MemoryStream()) { imagenes[i].Save(ms, ImageFormat.Png); pngs[i] = ms.ToArray(); }
    using (var f = new BinaryWriter(File.Create(ruta))) {
      f.Write((short)0); f.Write((short)1); f.Write((short)imagenes.Length);
      int offset = 6 + 16 * imagenes.Length;
      for (int i = 0; i < imagenes.Length; i++) {
        f.Write((byte)(imagenes[i].Width >= 256 ? 0 : imagenes[i].Width)); f.Write((byte)(imagenes[i].Height >= 256 ? 0 : imagenes[i].Height));
        f.Write((byte)0); f.Write((byte)0); f.Write((short)1); f.Write((short)32); f.Write(pngs[i].Length); f.Write(offset);
        offset += pngs[i].Length;
      }
      foreach (var p in pngs) f.Write(p);
    }
    Console.WriteLine("  " + ruta);
  }
}
'@

$logo = Join-Path $Raiz 'public\img\logo.png'
$iconos = Join-Path $Raiz 'public\icons'
New-Item -ItemType Directory -Force $iconos | Out-Null

Write-Output 'Símbolo:'
$simbolo = [Iconos]::Mascara($logo, 0, 620)
Write-Output 'Logo completo:'
$completo = [Iconos]::Mascara($logo, 0, 2000)

Write-Output 'Archivos:'
# "any": fondo blanco redondeado, símbolo al 72 %. "maskable": fondo completo, símbolo dentro de la zona segura (círculo del 80 %).
[Iconos]::Guardar([Iconos]::Componer($simbolo, 192, 192, 0.72, $true), (Join-Path $iconos 'icon-192.png'))
[Iconos]::Guardar([Iconos]::Componer($simbolo, 512, 512, 0.72, $true), (Join-Path $iconos 'icon-512.png'))
[Iconos]::Guardar([Iconos]::Componer($simbolo, 512, 512, 0.56, $false), (Join-Path $iconos 'icon-maskable-512.png'))
# iOS redondea las esquinas por su cuenta y rellena la transparencia de negro: fondo completo
[Iconos]::Guardar([Iconos]::Componer($simbolo, 180, 180, 0.68, $false), (Join-Path $iconos 'apple-touch-icon.png'))
[Iconos]::Guardar([Iconos]::Componer($simbolo, 32, 32, 0.86, $true), (Join-Path $iconos 'favicon-32.png'))
# Open Graph: el logo completo (símbolo y nombre) en 1200 x 630
[Iconos]::Guardar([Iconos]::Componer($completo, 1200, 630, 0.80, $false), (Join-Path $iconos 'og-image.png'))
[Iconos]::Ico(@(
  [Iconos]::Componer($simbolo, 16, 16, 0.90, $true),
  [Iconos]::Componer($simbolo, 32, 32, 0.86, $true),
  [Iconos]::Componer($simbolo, 48, 48, 0.84, $true)
), (Join-Path $Raiz 'public\favicon.ico'))
