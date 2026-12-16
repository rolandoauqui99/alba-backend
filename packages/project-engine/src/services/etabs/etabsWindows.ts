/**
 * What the captures of ETABS share, in C#: how its windows are found, read, told and photographed. It goes inside the
 * class of each capture, after these usings.
 */
export const ETABS_USINGS = String.raw`using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Automation;`;

export const ETABS_WINDOWS = String.raw`  const uint WM_SETTEXT = 0x0C, WM_GETTEXT = 0x0D, EM_SETSEL = 0xB1, BM_CLICK = 0xF5, WM_MOUSEMOVE = 0x200, WM_LBUTTONDOWN = 0x201, WM_LBUTTONUP = 0x202, LB_GETCURSEL = 0x188, LB_GETTEXT = 0x189, LB_GETCOUNT = 0x18B;

  [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }
  delegate bool Each(IntPtr window, IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each each, IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr window, Each each, IntPtr data);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr window);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr window, int how);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder name, int size);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool PostMessage(IntPtr window, uint message, IntPtr w, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "SendMessageTimeoutW")] static extern IntPtr Read(IntPtr window, uint message, IntPtr w, StringBuilder text, uint flags, uint wait, out IntPtr result);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "SendMessageTimeoutW")] static extern IntPtr Send(IntPtr window, uint message, IntPtr w, string text, uint flags, uint wait, out IntPtr result);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out RECT rect);
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr window, IntPtr canvas, uint flags);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out RECT rect, int size);

  static uint etabs;

  static string Text(IntPtr window) { var text = new StringBuilder(1024); IntPtr result; Read(window, WM_GETTEXT, (IntPtr)1024, text, 2, 3000, out result); return text.ToString(); }
  static string Item(IntPtr list, int index) { var text = new StringBuilder(1024); IntPtr result; Read(list, LB_GETTEXT, (IntPtr)index, text, 2, 3000, out result); return text.ToString(); }
  static int Ask(IntPtr window, uint message) { IntPtr result; Send(window, message, IntPtr.Zero, null, 2, 3000, out result); return (int)(long)result; }
  static bool Is(IntPtr window, string kind) { var name = new StringBuilder(256); GetClassName(window, name, 256); return name.ToString().Contains("." + kind + "."); }
  static List<IntPtr> Windows() {
    var found = new List<IntPtr>();
    EnumWindows((window, data) => { uint process; GetWindowThreadProcessId(window, out process); if (process == etabs && IsWindowVisible(window)) found.Add(window); return true; }, IntPtr.Zero);
    return found;
  }
  static List<IntPtr> Inside(IntPtr window) { var found = new List<IntPtr>(); EnumChildWindows(window, (child, data) => { if (IsWindowVisible(child)) found.Add(child); return true; }, IntPtr.Zero); return found; }
  static IntPtr Dialog(string title) { return Windows().FirstOrDefault(window => Text(window) == title); }

  static IntPtr WaitFor(string title, bool open) {
    for (var clock = Stopwatch.StartNew(); clock.ElapsedMilliseconds < 10000; Thread.Sleep(50)) { var dialog = Dialog(title); if ((dialog != IntPtr.Zero) == open) return dialog; }
    throw new Exception(open ? "ETABS no abrió la ventana «" + title + "»." : "ETABS no cerró la ventana «" + title + "».");
  }
  /// The button is told and not waited for: what it opens keeps ETABS busy until it is closed.
  static void Push(IntPtr dialog, string text) {
    var buttons = Inside(dialog).Where(child => Is(child, "BUTTON") && Text(child) == text).ToList();
    if (buttons.Count != 1) throw new Exception("La ventana «" + Text(dialog) + "» de ETABS no tiene el botón «" + text + "».");
    PostMessage(buttons[0], BM_CLICK, IntPtr.Zero, IntPtr.Zero);
  }
  static void Cancel(string title) { Push(Dialog(title), "Cancel"); WaitFor(title, false); }

  /// The window as it paints itself, whatever is over it, without the invisible border Windows gives it.
  static Bitmap Picture(IntPtr window) {
    RECT own, real, frame;
    // ETABS paints at its own scale; the frame is measured at that of the screen.
    var before = SetThreadDpiAwarenessContext((IntPtr)(-1)); GetWindowRect(window, out own);
    SetThreadDpiAwarenessContext((IntPtr)(-4)); GetWindowRect(window, out real);
    if (DwmGetWindowAttribute(window, 9, out frame, 16) != 0) frame = real;
    SetThreadDpiAwarenessContext(before);
    int width = own.R - own.L, height = own.B - own.T; double scale = (double)width / (real.R - real.L);
    int left = (int)Math.Ceiling((frame.L - real.L) * scale), top = (int)Math.Ceiling((frame.T - real.T) * scale);
    int right = (int)Math.Floor((frame.R - real.L) * scale) - 1, bottom = (int)Math.Floor((frame.B - real.T) * scale) - 1;
    using (var whole = new Bitmap(width, height)) {
      using (var graphics = Graphics.FromImage(whole)) { var canvas = graphics.GetHdc(); var painted = PrintWindow(window, canvas, 2); graphics.ReleaseHdc(canvas); if (!painted) throw new Exception("No se pudo capturar «" + Text(window) + "»."); }
      using (var cut = whole.Clone(new Rectangle(left, top, right - left, bottom - top), whole.PixelFormat)) return new Bitmap(cut);
    }
  }
  static void Photograph(IntPtr window, string path) { using (var picture = Picture(window)) picture.Save(path); }

  static AutomationElement Child(AutomationElement parent, ControlType type, string name) {
    foreach (AutomationElement item in parent.FindAll(TreeScope.Children, new PropertyCondition(AutomationElement.ControlTypeProperty, type)))
      if (name == null || item.Current.Name.TrimEnd('.').Equals(name, StringComparison.OrdinalIgnoreCase)) return item;
    throw new Exception("No se encontró «" + name + "» en el menú de ETABS.");
  }

  static void Say(params string[] parts) { Console.WriteLine(string.Join("\t", parts.Select(part => (part ?? "").Replace('\t', ' ').Replace('\r', ' ').Replace('\n', ' ')))); Console.Out.Flush(); }
  /// The main window of the only ETABS open, its process kept.
  static IntPtr Attach() {
    var open = Process.GetProcessesByName("ETABS").Where(process => process.MainWindowHandle != IntPtr.Zero).ToList();
    if (open.Count == 0) throw new Exception("Abre en ETABS el modelo del proyecto.");
    if (open.Count > 1) throw new Exception("Hay " + open.Count + " ETABS abiertos. Deja solo el del modelo del proyecto.");
    etabs = (uint)open[0].Id;
    var main = Windows().FirstOrDefault(window => Text(window).StartsWith("ETABS"));
    if (main == IntPtr.Zero) throw new Exception("Abre en ETABS el modelo del proyecto.");
    return main;
  }`;
