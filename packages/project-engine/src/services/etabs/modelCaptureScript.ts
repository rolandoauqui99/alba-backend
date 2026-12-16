import { ETABS_USINGS, ETABS_WINDOWS } from './etabsWindows.js';

/**
 * What photographs the model of the ETABS that is open, run by the PowerShell of Windows: its definitions, its views, its
 * tables and its results. Every dialog is left with Cancel or Close; OK is pressed only in the three that say what a view
 * shows (VIEWS). What it does not expect ends that step, leaves ETABS without dialogs and goes on with the next.
 *
 * Arguments: a file with a step on each line, its parts parted by tabs; the folder for the images; and a file whose
 * existence asks it to stop. It writes a line for each thing done, parted by tabs too: STEP number, SHOT step caption
 * file, NOTE step message, STOPPED, FAIL message, DONE.
 */
export const MODEL_CAPTURE_SCRIPT = String.raw`param([string]$Plan, [string]$Folder, [string]$Stop)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
try { Add-Type -ReferencedAssemblies System.Drawing, UIAutomationClient, UIAutomationTypes, WindowsBase -TypeDefinition @'
${ETABS_USINGS}

public static class ModelCapture {
  const string PLAN = "Select Plan View", DEFORMED = "Deformed Shape", FORCES = "Member Force Diagram for Frames/Piers/Spandrels/Links";
  /// The only dialogs whose OK is pressed: they change what a view shows and nothing of the model.
  static readonly string[] VIEWS = { PLAN, DEFORMED, FORCES };
  const int ENTER = 0x0D, ESCAPE = 0x1B, HOME = 0x24, UP = 0x26, RIGHT = 0x27, DOWN = 0x28;
${ETABS_WINDOWS}

  [StructLayout(LayoutKind.Sequential)] struct POINT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] struct LASTINPUT { public uint Size, Time; }
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT point);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window, uint which);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr GetParent(IntPtr window);
  [DllImport("user32.dll")] static extern int GetDlgCtrlID(IntPtr window);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT point);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LASTINPUT input);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "SendMessageTimeoutW")] static extern IntPtr SendRaw(IntPtr window, uint message, IntPtr w, IntPtr l, uint flags, uint wait, out IntPtr result);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint process);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll")] static extern IntPtr VirtualAllocEx(IntPtr process, IntPtr at, IntPtr size, uint type, uint access);
  [DllImport("kernel32.dll")] static extern bool VirtualFreeEx(IntPtr process, IntPtr at, IntPtr size, uint type);
  [DllImport("kernel32.dll")] static extern bool WriteProcessMemory(IntPtr process, IntPtr at, byte[] bytes, IntPtr size, IntPtr written);
  [DllImport("kernel32.dll")] static extern bool ReadProcessMemory(IntPtr process, IntPtr at, byte[] bytes, IntPtr size, IntPtr read);

  class Stopped : Exception { }
  static IntPtr main; static string folder, stop; static int step, shots; static bool viewed; static List<IntPtr> standing;

  static void Check() { if (File.Exists(stop)) throw new Stopped(); }
  static long Tell(IntPtr window, uint message, long w, long l) { IntPtr result; SendRaw(window, message, (IntPtr)w, (IntPtr)l, 2, 5000, out result); return (long)result; }
  static void Key(IntPtr window, int key) { PostMessage(window, 0x100, (IntPtr)key, (IntPtr)1); PostMessage(window, 0x101, (IntPtr)key, unchecked((IntPtr)(int)0xC0000001)); }
  static bool Until(int wait, Func<bool> done) { for (var clock = Stopwatch.StartNew(); clock.ElapsedMilliseconds < wait; Thread.Sleep(80)) if (done()) return true; return done(); }
  static string Class(IntPtr window) { var name = new StringBuilder(256); GetClassName(window, name, 256); return name.ToString(); }
  /// Where a window starts on the screen, and how many of its own units a pixel of it is.
  static double[] Place(IntPtr window) {
    RECT real, own;
    var before = SetThreadDpiAwarenessContext((IntPtr)(-4)); GetWindowRect(window, out real);
    SetThreadDpiAwarenessContext((IntPtr)(-1)); GetWindowRect(window, out own); SetThreadDpiAwarenessContext(before);
    return new[] { real.L, real.T, (double)(own.R - own.L) / Math.Max(1, real.R - real.L) };
  }
  static int[] Extent(IntPtr window) { RECT own; var before = SetThreadDpiAwarenessContext((IntPtr)(-1)); GetWindowRect(window, out own); SetThreadDpiAwarenessContext(before); return new[] { own.R - own.L, own.B - own.T }; }
  static void Resize(IntPtr window, int width, int height) { var before = SetThreadDpiAwarenessContext((IntPtr)(-1)); SetWindowPos(window, IntPtr.Zero, 0, 0, width, height, 0x16); SetThreadDpiAwarenessContext(before); Thread.Sleep(350); }

  static void Keep(Bitmap picture, string caption) { var path = Path.Combine(folder, "m" + (++shots) + ".png"); picture.Save(path); Say("SHOT", step.ToString(), caption, path); }
  static void Shot(IntPtr window, string caption) { using (var picture = Picture(window)) Keep(picture, caption); }

  static IntPtr Popup(List<IntPtr> before) { return Windows().FirstOrDefault(window => window != main && Is(window, "Window") && Text(window) == "" && !(before ?? standing).Contains(window)); }
  static List<IntPtr> Dialogs() { return Windows().Where(window => window != main && !standing.Contains(window) && Text(window) != "").ToList(); }
  static IntPtr Button(IntPtr dialog, string text) { return Inside(dialog).FirstOrDefault(child => Is(child, "BUTTON") && Text(child).Contains(text)); }

  /// Chooses an item of a menu that is open, only once it is seen lit at the height it has.
  static void Light(IntPtr popup, int row) {
    for (var tries = 0; tries < 60; tries++) {
      using (var picture = Picture(popup)) { var at = picture.GetPixel(picture.Width - 30, Math.Max(0, Math.Min(picture.Height - 1, row))); if (at.B > 225 && at.R < 200) { Key(popup, ENTER); return; } }
      Key(popup, DOWN); Thread.Sleep(70);
    }
    Key(popup, ESCAPE); throw new Exception("No se pudo elegir una opción del menú de ETABS.");
  }
  /// An item of the menus by its way to it; above is how many items over that one is the wanted, for those it does not name.
  static void Choose(double above, params string[] way) {
    var opened = new List<ExpandCollapsePattern>();
    try {
      var at = Child(AutomationElement.FromHandle(main), ControlType.MenuBar, null); var popup = IntPtr.Zero;
      foreach (var name in way.Take(way.Length - 1)) {
        var before = Windows(); at = Child(at, ControlType.MenuItem, name);
        var fold = (ExpandCollapsePattern)at.GetCurrentPattern(ExpandCollapsePattern.Pattern); fold.Expand(); opened.Insert(0, fold);
        // Just after a dialog is left, ETABS may let the first try go by.
        if (!Until(2500, () => (popup = Popup(before)) != IntPtr.Zero)) { fold.Collapse(); Thread.Sleep(500); fold.Expand(); }
        if (!Until(4000, () => (popup = Popup(before)) != IntPtr.Zero)) throw new Exception("ETABS no abrió el menú «" + name + "».");
        Thread.Sleep(300);
      }
      var item = Child(at, ControlType.MenuItem, way.Last());
      if (above == 0 && !item.Current.IsEnabled) throw new Exception("ETABS no permite «" + way.Last() + "» con este modelo.");
      var place = item.Current.BoundingRectangle; var corner = Place(popup);
      Light(popup, (int)((place.Y + place.Height * (0.5 - above) - corner[1]) * corner[2]));
    } catch { foreach (var fold in opened) try { fold.Collapse(); } catch { } throw; }
  }
  static IntPtr Open(string title, double above, params string[] way) {
    if (!Until(4000, () => Dialogs().Count == 0 && IsWindowEnabled(main))) throw new Exception("ETABS tiene una ventana abierta.");
    Choose(above, way); List<IntPtr> found = null;
    if (!Until(12000, () => (found = Dialogs()).Count > 0)) throw new Exception("ETABS no abrió la ventana «" + title + "».");
    Until(3000, () => Text(found[0]) == title);
    if (Text(found[0]) != title) throw new Exception("ETABS abrió «" + Text(found[0]) + "» en lugar de «" + title + "».");
    Thread.Sleep(350); return found[0];
  }
  static IntPtr OpenFrom(IntPtr parent, IntPtr button) {
    if (button == IntPtr.Zero) throw new Exception("La ventana «" + Text(parent) + "» de ETABS no tiene el botón esperado.");
    var before = Windows(); var found = IntPtr.Zero; PostMessage(button, BM_CLICK, IntPtr.Zero, IntPtr.Zero);
    if (!Until(10000, () => (found = Windows().FirstOrDefault(window => !before.Contains(window) && Text(window) != "")) != IntPtr.Zero)) throw new Exception("«" + Text(button) + "» no abrió ninguna ventana de ETABS.");
    Thread.Sleep(350); return found;
  }
  static void Gone(IntPtr dialog) { var title = Text(dialog); if (!Until(10000, () => !Windows().Contains(dialog))) throw new Exception("ETABS no cerró la ventana «" + title + "»."); }
  static void Leave(IntPtr dialog) { Push(dialog, Inside(dialog).Any(child => Is(child, "BUTTON") && Text(child) == "Cancel") ? "Cancel" : "Close"); Gone(dialog); }
  static void Accept(IntPtr dialog) {
    if (!VIEWS.Contains(Text(dialog))) throw new Exception("«" + Text(dialog) + "» no es una ventana de vista.");
    Push(dialog, "OK"); Gone(dialog); viewed = true; Thread.Sleep(700);
  }
  /// Leaves ETABS without menus or dialogs, whatever was being done.
  static void Recover() {
    for (var tries = 0; tries < 8; tries++) {
      var menu = Popup(null); if (menu != IntPtr.Zero && Dialogs().Count == 0) { Key(menu, ESCAPE); Thread.Sleep(300); }
      var dialog = Dialogs().FirstOrDefault(window => IsWindowEnabled(window));
      if (dialog == IntPtr.Zero) { if (Dialogs().Count == 0 && IsWindowEnabled(main)) return; Thread.Sleep(400); continue; }
      try { Leave(dialog); } catch { Thread.Sleep(500); }
    }
    throw new Exception("ETABS quedó con la ventana «" + Dialogs().Select(Text).FirstOrDefault() + "» abierta. Ciérrala sin guardar cambios.");
  }

  static List<string> Items(IntPtr list) { return Enumerable.Range(0, Ask(list, LB_GETCOUNT)).Select(index => Item(list, index)).ToList(); }
  static void Pick(IntPtr list, string name) {
    var index = Items(list).IndexOf(name); if (index < 0) throw new Exception("La lista de ETABS no tiene «" + name + "».");
    Key(list, HOME); for (var down = 0; down < index; down++) Key(list, DOWN);
    if (!Until(3000, () => Ask(list, LB_GETCURSEL) == index)) throw new Exception("La lista de ETABS no eligió «" + name + "».");
    Thread.Sleep(150);
  }
  static bool Names(IntPtr dialog, string name) { return Inside(dialog).Any(child => Text(child) == name); }

  /// A dialog with a list, and the one each of its items opens, or only some of them. Those that do not offer it are only on the list.
  static void Listed(string title, double above, string item, string button, bool named, string[] only) {
    var dialog = Open(title, above, "Define", item); Shot(dialog, "");
    var list = Inside(dialog).First(child => Is(child, "LISTBOX"));
    foreach (var name in Items(list).Where(each => only.Length == 0 || only.Contains(each))) {
      Check(); Pick(list, name);
      var open = Button(dialog, button); if (open == IntPtr.Zero || !IsWindowEnabled(open)) continue;
      var data = OpenFrom(dialog, open);
      if (named && !Names(data, name)) throw new Exception("ETABS abrió otro elemento en lugar de «" + name + "».");
      Shot(data, name); Leave(data);
    }
    Leave(dialog);
  }
  static AutomationElement Grid(IntPtr dialog) {
    var grid = AutomationElement.FromHandle(dialog).FindFirst(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Table));
    if (grid == null) throw new Exception("No se pudo leer la tabla de «" + Text(dialog) + "».");
    return grid;
  }
  static string Value(AutomationElement element) { return ((ValuePattern)element.GetCurrentPattern(ValuePattern.Pattern)).Current.Value; }

  static void Cases() {
    var dialog = Open("Load Cases", 1, "Define", "Load Combinations"); Shot(dialog, "");
    var grid = Grid(dialog); var handle = (IntPtr)grid.Current.NativeWindowHandle;
    var names = grid.FindAll(TreeScope.Descendants, Condition.TrueCondition).Cast<AutomationElement>().Where(cell => cell.Current.Name.StartsWith("Load Case Name Row")).Select(cell => Value(cell)).ToList();
    for (var index = 0; index < names.Count; index++) {
      Check(); if (index > 0) { Key(handle, DOWN); Thread.Sleep(250); }
      var data = OpenFrom(dialog, Button(dialog, "Show Case..."));
      if (!Names(data, names[index])) throw new Exception("ETABS abrió otro caso en lugar de «" + names[index] + "».");
      Shot(data, names[index]); Leave(data);
    }
    Leave(dialog);
  }
  static void Stories() {
    var dialog = Open("Edit Story and Grid System Data", -1.24, "Edit", "Add to Model from Template");
    var data = OpenFrom(dialog, Button(dialog, "Show Story")); Shot(data, ""); Leave(data); Leave(dialog);
  }
  static void Sections(string[] names) {
    var dialog = Open("Frame Properties", 0, "Define", "Section Properties", "Frame Sections"); Shot(dialog, "");
    var group = Inside(dialog).First(child => Text(child) == "Properties"); var list = Inside(group).First(child => Is(child, "LISTBOX")); var find = Inside(group).First(child => Is(child, "EDIT"));
    foreach (var name in names) {
      Check(); IntPtr result; Send(find, WM_SETTEXT, IntPtr.Zero, name, 2, 3000, out result);
      if (!Until(2000, () => Item(list, Ask(list, LB_GETCURSEL)) == name)) throw new Exception("La lista de ETABS no eligió la sección «" + name + "».");
      var data = OpenFrom(dialog, Button(dialog, "Show Property..."));
      var own = Inside(data).FirstOrDefault(child => Is(child, "EDIT") && Text(child) == name); if (own == IntPtr.Zero) throw new Exception("ETABS abrió otra sección en lugar de «" + name + "».");
      PostMessage(own, EM_SETSEL, IntPtr.Zero, IntPtr.Zero); Thread.Sleep(100); Shot(data, name);
      var properties = Button(data, "Show Section Properties...");
      if (properties != IntPtr.Zero && IsWindowEnabled(properties)) {
        var values = OpenFrom(data, properties); if (!Names(values, name)) throw new Exception("ETABS mostró las propiedades de otra sección en lugar de «" + name + "».");
        Shot(values, name); Leave(values);
      }
      Leave(data);
    }
    Leave(dialog);
  }

  static IntPtr View() {
    var view = Inside(main).FirstOrDefault(child => !Is(child, "STATIC") && (Text(child).StartsWith("3-D View") || Text(child).StartsWith("Plan View") || Text(child).StartsWith("Elevation View")));
    if (view == IntPtr.Zero) throw new Exception("ETABS no tiene ninguna vista del modelo al frente.");
    return view;
  }
  /// What is drawn can only be taken from the screen: ETABS is put over the rest for a moment, without being given the keyboard.
  static void ShotView(string caption, string shows) {
    if (!Until(4000, () => Text(View()).Contains(shows))) throw new Exception("La vista de ETABS no muestra «" + caption + "».");
    for (var tries = 1; ; tries++) {
      var view = View(); var front = GetForegroundWindow(); Bitmap taken = null; var covered = false;
      var before = SetThreadDpiAwarenessContext((IntPtr)(-4)); SetWindowPos(main, (IntPtr)(-1), 0, 0, 0, 0, 0x13);
      try {
        Thread.Sleep(900 + 800 * tries); RECT at; GetWindowRect(view, out at);
        covered = new[] { 0.1, 0.5, 0.9 }.Any(part => GetAncestor(WindowFromPoint(new POINT { X = (int)(at.L + (at.R - at.L) * part), Y = (int)(at.T + (at.B - at.T) * part) }), 2) != main);
        if (!covered) { taken = new Bitmap(at.R - at.L, at.B - at.T); using (var graphics = Graphics.FromImage(taken)) graphics.CopyFromScreen(at.L, at.T, 0, 0, taken.Size); }
      } finally { SetWindowPos(main, (IntPtr)(-2), 0, 0, 0, 0, 0x13); if (front != main && front != IntPtr.Zero) SetWindowPos(main, front, 0, 0, 0, 0, 0x13); SetThreadDpiAwarenessContext(before); }
      if (taken != null) using (taken) { var drawn = Drawn(taken); if (!drawn.IsEmpty) { using (var cut = taken.Clone(drawn, taken.PixelFormat)) Keep(cut, caption); return; } }
      if (tries == 3) throw new Exception(covered ? "Otra ventana tapa la vista de ETABS." : "La vista de ETABS salió en blanco.");
    }
  }
  /// What of an image is not its background, with some room around.
  static Rectangle Drawn(Bitmap image) {
    var data = image.LockBits(new Rectangle(0, 0, image.Width, image.Height), System.Drawing.Imaging.ImageLockMode.ReadOnly, System.Drawing.Imaging.PixelFormat.Format32bppRgb);
    var pixels = new int[image.Width * image.Height]; Marshal.Copy(data.Scan0, pixels, 0, pixels.Length); image.UnlockBits(data);
    int ground = pixels[3 * image.Width + 3], left = image.Width, top = image.Height, right = -1, bottom = -1;
    for (var y = 2; y < image.Height - 2; y++) for (var x = 2; x < image.Width - 2; x++) if (pixels[y * image.Width + x] != ground) { if (x < left) left = x; if (x > right) right = x; if (y < top) top = y; if (y > bottom) bottom = y; }
    if (right - left < 20 || bottom - top < 20) return Rectangle.Empty;
    left = Math.Max(0, left - 16); top = Math.Max(0, top - 16); return new Rectangle(left, top, Math.Min(image.Width, right + 17) - left, Math.Min(image.Height, bottom + 17) - top);
  }
  /// The title of a view says in brackets the unit of what it shows over the model.
  static void Plain() {
    if (!Text(View()).Contains("[")) return;
    Choose(0, "Display", "Undeformed Shape"); viewed = true;
    if (!Until(6000, () => !Text(View()).Contains("["))) throw new Exception("ETABS no volvió a la forma sin deformar.");
    Thread.Sleep(500);
  }
  static void Whole() { Choose(0, "View", "Restore Full View"); Thread.Sleep(900); }

  static bool[] Ink(Bitmap image, int centerX, int centerY) {
    var ink = new bool[256];
    for (var y = 0; y < 16; y++) for (var x = 0; x < 16; x++) { int atX = centerX - 8 + x, atY = centerY - 8 + y; if (atX >= 0 && atY >= 0 && atX < image.Width && atY < image.Height) ink[y * 16 + x] = image.GetPixel(atX, atY).GetBrightness() < 0.55; }
    return ink;
  }
  /// A toolbar, that has no frame of its own.
  static Bitmap Bar(IntPtr strip) {
    var size = Extent(strip); var picture = new Bitmap(Math.Max(1, size[0]), Math.Max(1, size[1]));
    using (var graphics = Graphics.FromImage(picture)) { var canvas = graphics.GetHdc(); PrintWindow(strip, canvas, 2); graphics.ReleaseHdc(canvas); }
    return picture;
  }
  /// The button of the toolbar with the drawing that the menu gives to Set 3D View: it goes to the 3D view with no dialog.
  static void Solid() {
    if (Text(View()).StartsWith("3-D View")) return;
    var before = Windows(); var menu = Child(Child(AutomationElement.FromHandle(main), ControlType.MenuBar, null), ControlType.MenuItem, "View");
    var fold = (ExpandCollapsePattern)menu.GetCurrentPattern(ExpandCollapsePattern.Pattern); var popup = IntPtr.Zero; bool[] icon;
    fold.Expand();
    try {
      if (!Until(4000, () => (popup = Popup(before)) != IntPtr.Zero)) throw new Exception("ETABS no abrió el menú «View».");
      Thread.Sleep(300); var place = Child(menu, ControlType.MenuItem, "Set 3D View").Current.BoundingRectangle; var corner = Place(popup);
      using (var picture = Picture(popup)) icon = Ink(picture, 15, (int)((place.Y + place.Height / 2 - corner[1]) * corner[2]));
    } finally { fold.Collapse(); }
    Thread.Sleep(300); AutomationElement best = null; double score = 0;
    foreach (AutomationElement strip in AutomationElement.FromHandle(main).FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.ToolBar))) {
      var handle = (IntPtr)strip.Current.NativeWindowHandle; if (handle == IntPtr.Zero || !IsWindowVisible(handle)) continue;
      var corner = Place(handle);
      using (var picture = Bar(handle)) foreach (AutomationElement button in strip.FindAll(TreeScope.Children, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button))) {
        var place = button.Current.BoundingRectangle; if (!button.Current.IsEnabled || place.Width < 10 || place.Width > 60) continue;
        int x = (int)((place.X + place.Width / 2 - corner[0]) * corner[2]), y = (int)((place.Y + place.Height / 2 - corner[1]) * corner[2]);
        for (var moveX = -3; moveX <= 3; moveX++) for (var moveY = -3; moveY <= 3; moveY++) {
          var own = Ink(picture, x + moveX, y + moveY); int both = 0, any = 0;
          for (var index = 0; index < 256; index++) { if (icon[index] && own[index]) both++; if (icon[index] || own[index]) any++; }
          var same = any < 12 ? 0 : (double)both / any; if (same > score) { score = same; best = button; }
        }
      }
    }
    if (best == null || score < 0.8) throw new Exception("No se encontró en ETABS el botón de la vista 3D (" + score.ToString("0.00") + ").");
    ((InvokePattern)best.GetCurrentPattern(InvokePattern.Pattern)).Invoke(); viewed = true;
    if (!Until(6000, () => Text(View()).StartsWith("3-D View"))) throw new Exception("ETABS no volvió a la vista 3D.");
    Thread.Sleep(500);
  }
  static void Plans() {
    Plain(); List<string> names = null;
    for (var index = 0; names == null || index < names.Count; index++) {
      Check(); var dialog = Open(PLAN, 0, "View", "Set Plan View"); var list = Inside(dialog).First(child => Is(child, "LISTBOX"));
      // From the first story up; the base is not one.
      if (names == null) { names = Items(list).Where(name => name != "Base").Reverse().ToList(); if (names.Count == 0) { Leave(dialog); return; } }
      Pick(list, names[index]); Accept(dialog); Whole(); ShotView(names[index], "Plan View - " + names[index] + " ");
    }
  }

  static void Radio(IntPtr dialog, string text) { Push(dialog, text); Thread.Sleep(350); }
  static int Find(IntPtr box, string value) { IntPtr result; Send(box, 0x158, (IntPtr)(-1), value, 2, 5000, out result); return (int)(long)result; }
  /// Chosen by message, a list does not tell its window by itself.
  static void Turn(IntPtr box, int index) { Tell(box, 0x14E, index, 0); PostMessage(GetParent(box), 0x111, (IntPtr)((1 << 16) | (GetDlgCtrlID(box) & 0xFFFF)), box); }
  static void Drop(IntPtr dialog, string value) {
    var box = Inside(dialog).FirstOrDefault(child => Is(child, "COMBOBOX") && IsWindowEnabled(child) && Find(child, value) >= 0);
    if (box == IntPtr.Zero) throw new Exception("«" + Text(dialog) + "» no ofrece «" + value + "».");
    Turn(box, Find(box, value)); if (!Until(2000, () => Text(box) == value)) throw new Exception("«" + Text(dialog) + "» no eligió «" + value + "».");
    Thread.Sleep(250);
  }
  static void Shape(string kind, string name) {
    Solid(); var dialog = Open(DEFORMED, 0, "Display", "Deformed Shape");
    Radio(dialog, kind); Drop(dialog, name); Accept(dialog); Whole(); ShotView(name, "Displacements (" + name + ")");
  }
  static void Diagram(string kind, string name, string component) {
    Solid(); var dialog = Open(FORCES, 0, "Display", "Force/Stress Diagrams", "Frame/Pier/Spandrel/Link Forces");
    Radio(dialog, kind); Drop(dialog, name); Radio(dialog, component); Accept(dialog); Whole();
    // The title words it its own way: "Shear Force 2-2" for "Shear 2-2".
    if (!Until(3000, () => component.Split(' ').All(word => Text(View()).Contains(word)))) throw new Exception("La vista de ETABS no muestra «" + component + "» de " + name + ".");
    ShotView(name + " - " + component, "(" + name + ")");
  }

  // The plots of the stories, on a tab of their own with a list of properties at the side.
  static IntPtr Plot(string text) { return Inside(main).FirstOrDefault(child => Text(child) == text); }
  static AutomationElement Property(string name) {
    var row = AutomationElement.FromHandle(Plot("PropertyGridView")).FindFirst(TreeScope.Descendants, new AndCondition(new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.DataItem), new PropertyCondition(AutomationElement.NameProperty, name)));
    if (row == null) throw new Exception("El gráfico de ETABS no tiene «" + name + "».");
    return row;
  }
  static string Chosen() { var all = Inside(main); var at = all.FindIndex(child => Text(child) == "Description Pane"); return at < 0 || at + 1 >= all.Count ? "" : Text(all[at + 1]).Trim(); }
  static void Put(string name, string value) {
    if (Value(Property(name)) == value) return;
    var grid = Plot("PropertyGridView");
    for (var tries = 0; tries < 40 && Chosen() != name; tries++) { Key(grid, tries < 18 ? UP : DOWN); Thread.Sleep(130); }
    if (Chosen() != name) throw new Exception("No se pudo elegir «" + name + "» en el gráfico de ETABS.");
    var list = IntPtr.Zero; var arrow = Inside(grid).FirstOrDefault(child => Is(child, "BUTTON")); if (arrow == IntPtr.Zero) throw new Exception("ETABS no deja elegir «" + name + "».");
    PostMessage(arrow, BM_CLICK, IntPtr.Zero, IntPtr.Zero);
    if (!Until(3000, () => (list = Windows().Where(window => window != main).SelectMany(window => Inside(window)).FirstOrDefault(child => Is(child, "LISTBOX"))) != IntPtr.Zero)) throw new Exception("ETABS no mostró las opciones de «" + name + "».");
    int at = Ask(list, LB_GETCURSEL), to = Items(list).IndexOf(value); if (to < 0) { Key(list, ESCAPE); throw new Exception("El gráfico de ETABS no ofrece «" + value + "»."); }
    for (; at < to; at++) Key(list, DOWN); for (; at > to; at--) Key(list, UP); Thread.Sleep(250);
    if (Ask(list, LB_GETCURSEL) != to) { Key(list, ESCAPE); throw new Exception("El gráfico de ETABS no eligió «" + value + "»."); }
    // Chosen from its list the plot is drawn again; written as a value, only the name would change.
    Key(list, ENTER); if (!Until(4000, () => Dialogs().Count > 0 || Value(Property(name)) == value) || Dialogs().Count > 0) throw new Exception("El gráfico de ETABS no aceptó «" + value + "».");
    Thread.Sleep(900);
  }
  static void Plots(string[] wanted) {
    var before = Inside(main); Choose(0, "Display", "Story Response Plots"); var tab = IntPtr.Zero;
    if (!Until(10000, () => (tab = Inside(main).FirstOrDefault(child => !before.Contains(child) && Text(child) == "Story Response" && !Is(child, "STATIC"))) != IntPtr.Zero)) throw new Exception("ETABS no abrió los gráficos por piso.");
    try {
      Until(5000, () => Plot("PropertyGridView") != IntPtr.Zero); Thread.Sleep(600);
      foreach (var each in wanted) { Check(); var parts = each.Split('|'); Put("Display Type", parts[0]); Put("Case/Combo", parts[1]); Shot(tab, each); }
    } finally { PostMessage(tab, 0x10, IntPtr.Zero, IntPtr.Zero); Thread.Sleep(900); }
  }

  // The tables, from the tree of the model explorer.
  static AutomationElement[] Elements(AutomationElement parent) {
    var cache = new CacheRequest(); cache.Add(AutomationElement.NameProperty); cache.Add(AutomationElement.BoundingRectangleProperty);
    using (cache.Activate()) return parent.FindAll(TreeScope.Children, Condition.TrueCondition).Cast<AutomationElement>().ToArray();
  }
  class Sight { public IntPtr Grid; public double Right, Bottom, RowBottom, LastCell; public int Columns; public List<int> Rows = new List<int>(), Cells = new List<int>(); }
  /// The rows and columns of the table that are whole in sight, in the units of its window.
  static Sight See(IntPtr window) {
    var grid = Grid(window); var corner = Place(window); var box = grid.Current.BoundingRectangle; var sight = new Sight { Grid = (IntPtr)grid.Current.NativeWindowHandle };
    Func<double, double> across = x => (x - corner[0]) * corner[2], down = y => (y - corner[1]) * corner[2];
    sight.Right = across(box.Right); sight.Bottom = down(box.Bottom); var bars = Bars(window);
    double low = sight.Bottom - (bars[1] ? 17 : 0), far = sight.Right - (bars[0] ? 17 : 0), head = 0;
    foreach (var row in Elements(grid)) {
      var place = row.Cached.BoundingRectangle; if (place.IsEmpty || double.IsInfinity(place.Bottom)) continue;
      if (row.Cached.Name == "Top Row") {
        head = down(place.Bottom); var cells = Elements(row); sight.Columns = cells.Length - 1;
        for (var index = 1; index < cells.Length; index++) {
          var cell = cells[index].Cached.BoundingRectangle; if (cell.IsEmpty || cell.Width <= 0 || cell.Width > 5000) continue;
          sight.LastCell = Math.Max(sight.LastCell, across(cell.Right)); if (across(cell.Right) <= far + 2) sight.Cells.Add(index - 1);
        }
      } else if (row.Cached.Name.StartsWith("Row ") && place.Height > 12 && place.Height < 100) {
        int index; if (!int.TryParse(row.Cached.Name.Substring(4), out index)) continue;
        if (sight.RowBottom == 0 && down(place.Bottom) > head + 10) sight.RowBottom = down(place.Bottom);
        if (down(place.Bottom) <= low + 2 && down(place.Bottom) > head + 10) sight.Rows.Add(index);
      }
    }
    return sight;
  }
  static bool[] Bars(IntPtr window) { var bars = new bool[2]; foreach (var child in Inside(window)) if (Is(child, "SCROLLBAR")) { var size = Extent(child); bars[size[1] > size[0] ? 0 : 1] = true; } return bars; }

  static void Idle() {
    if (!Until(60000, () => { var last = new LASTINPUT { Size = 8 }; GetLastInputInfo(ref last); return unchecked((uint)Environment.TickCount - last.Time) > 1200; })) throw new Exception("ETABS necesita el puntero un instante para abrir las tablas y el mouse está en uso.");
  }
  static long Node(IntPtr tree, IntPtr process, IntPtr room, long node, string name) {
    for (; node != 0; node = Tell(tree, 0x110A, 1, node)) {
      var ask = new byte[64]; BitConverter.GetBytes(1).CopyTo(ask, 0); BitConverter.GetBytes(node).CopyTo(ask, 8); BitConverter.GetBytes((long)room + 256).CopyTo(ask, 24); BitConverter.GetBytes(1000).CopyTo(ask, 32);
      WriteProcessMemory(process, room, ask, (IntPtr)64, IntPtr.Zero); Tell(tree, 0x113E, 0, (long)room);
      var text = new byte[2000]; ReadProcessMemory(process, (IntPtr)((long)room + 256), text, (IntPtr)2000, IntPtr.Zero);
      if (Encoding.Unicode.GetString(text).Split('\0')[0].Trim() == name) return node;
      var inside = Node(tree, process, room, Tell(tree, 0x110A, 4, node), name); if (inside != 0) return inside;
    }
    return 0;
  }
  static IntPtr Tables(string group) {
    const string EXPLORER = "Muestra el Model Explorer en ETABS para capturar las tablas.";
    var tabs = Inside(main).FirstOrDefault(child => Is(child, "SysTabControl32")); if (tabs == IntPtr.Zero) throw new Exception(EXPLORER);
    Tell(tabs, 0x1330, 2, 0); Thread.Sleep(600);
    var tree = Inside(main).FirstOrDefault(child => Is(child, "SysTreeView32")); if (tree == IntPtr.Zero) throw new Exception(EXPLORER);
    var place = new byte[16]; var process = OpenProcess(0x38, false, etabs); var room = VirtualAllocEx(process, IntPtr.Zero, (IntPtr)4096, 0x3000, 4);
    if (room == IntPtr.Zero) throw new Exception("No se pudo leer el Model Explorer de ETABS.");
    try {
      var node = Node(tree, process, room, Tell(tree, 0x110A, 0, 0), group); if (node == 0) throw new Exception("ETABS no tiene el grupo de tablas «" + group + "».");
      Tell(tree, 0x1114, 0, node); Tell(tree, 0x110B, 9, node); Thread.Sleep(250);
      BitConverter.GetBytes(node).CopyTo(place, 0); WriteProcessMemory(process, room, place, (IntPtr)16, IntPtr.Zero); Tell(tree, 0x1104, 1, (long)room); ReadProcessMemory(process, room, place, (IntPtr)16, IntPtr.Zero);
    } finally { VirtualFreeEx(process, room, IntPtr.Zero, 0x8000); CloseHandle(process); }
    int x = BitConverter.ToInt32(place, 0) + 14, top = BitConverter.ToInt32(place, 4), low = BitConverter.ToInt32(place, 12); var popup = IntPtr.Zero;
    for (var tries = 0; tries < 3 && popup == IntPtr.Zero; tries++) {
      // ETABS reads the pointer somewhat over where it is.
      Check(); Idle(); var y = tries == 1 ? (top + low) / 2 + 1 : low - 3; var corner = Place(tree); var at = (IntPtr)((y << 16) | x);
      // Its menu comes out only with the pointer over the group: it is lent for an instant and put back.
      var before = SetThreadDpiAwarenessContext((IntPtr)(-4)); POINT was; GetCursorPos(out was); SetCursorPos((int)Math.Round(corner[0] + x / corner[2]), (int)Math.Round(corner[1] + y / corner[2]));
      try { PostMessage(tree, 0x204, (IntPtr)2, at); PostMessage(tree, 0x205, IntPtr.Zero, at); Thread.Sleep(220); } finally { SetCursorPos(was.X, was.Y); SetThreadDpiAwarenessContext(before); }
      Until(8000, () => { if (Windows().Any(window => Class(window) == "#32768")) return true; PostMessage(tree, WM_MOUSEMOVE, IntPtr.Zero, (IntPtr)((5 << 16) | 300)); return (popup = Popup(null)) != IntPtr.Zero; });
      // Missed, what opens is the menu of the window itself.
      if (popup == IntPtr.Zero) foreach (var stray in Windows().Where(window => Class(window) == "#32768")) { PostMessage(stray, 0x100, (IntPtr)ESCAPE, (IntPtr)1); Thread.Sleep(400); }
    }
    if (popup == IntPtr.Zero) throw new Exception("ETABS no mostró el menú de las tablas.");
    var first = AutomationElement.FromHandle(popup).FindFirst(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.MenuItem));
    if (first == null || !first.Current.Name.StartsWith("Show Tables")) { Key(popup, ESCAPE); throw new Exception("ETABS no ofreció mostrar las tablas."); }
    Light(popup, 14);
    // They are all in one window, whose list goes on filling after it shows.
    var had = -1;
    for (var clock = Stopwatch.StartNew(); clock.ElapsedMilliseconds < 120000; ) {
      Thread.Sleep(900); var window = Dialogs().FirstOrDefault(dialog => Inside(dialog).Any(child => Text(child) == "Add Tables...")); if (window == IntPtr.Zero) continue;
      var now = (int)Tell(Inside(window).First(child => Is(child, "COMBOBOX")), 0x146, 0, 0); if (now > 0 && now == had) return window; had = now;
    }
    throw new Exception("ETABS no mostró las tablas de «" + group + "».");
  }
  static void Tabled(string group, string[] names) {
    var window = Tables(group); var was = Extent(window);
    try {
      var box = Inside(window).First(child => Is(child, "COMBOBOX")); if (names.All(name => Find(box, name) < 0)) throw new Exception("ETABS no tiene estas tablas en «" + group + "».");
      foreach (var name in names) { Check(); Table(window, name, was[1]); }
    } finally { Resize(window, was[0], was[1]); Leave(window); }
  }
  /// A table in as many images as its rows and its columns need. The model may not have it.
  static void Table(IntPtr window, string name, int height) {
    var box = Inside(window).First(child => Is(child, "COMBOBOX")); var index = Find(box, name); if (index < 0) return;
    Resize(window, 1500, height); Turn(box, index);
    if (!Until(20000, () => Text(window) == name)) throw new Exception("ETABS no mostró la tabla «" + name + "».");
    Thread.Sleep(450); var total = Inside(window).Select(child => Text(child)).FirstOrDefault(text => text.StartsWith("of ")); var count = total == null ? 0 : int.Parse(new string(total.Where(char.IsDigit).ToArray())); if (count == 0) return;
    var sight = See(window); var size = Extent(window); var aside = Bars(window)[1]; var most = count > 14 ? 25 : 14;
    Resize(window, Math.Min(1500, Math.Max(800, (int)(size[0] - sight.Right + sight.LastCell + (count > most ? 24 : 4)))), (int)(sight.RowBottom + 22 * (Math.Min(most, count) - 1) + size[1] - sight.Bottom + 6 + (aside ? 20 : 0)));
    int atRow = 0, atCell = 0, last = -1;
    while (true) {
      Check(); sight = See(window); if (sight.Rows.Count == 0 || sight.Rows.Last() <= last || sight.Rows[0] > last + 1) throw new Exception("No se pudo recorrer la tabla «" + name + "».");
      last = sight.Rows.Last(); var rows = sight.Rows.Count; Shot(window, name);
      for (var cell = sight.Cells.Last(); cell < sight.Columns - 1; ) {
        var to = Math.Min(sight.Columns - 1, cell + Math.Max(1, sight.Cells.Count - 1)); for (; atCell < to; atCell++) Key(sight.Grid, RIGHT); Thread.Sleep(500);
        sight = See(window); if (sight.Cells.Count == 0 || sight.Cells.Last() <= cell || sight.Cells[0] > cell + 1) throw new Exception("No se pudieron recorrer las columnas de «" + name + "».");
        cell = sight.Cells.Last(); Shot(window, name);
      }
      if (atCell > 0) { Key(sight.Grid, HOME); atCell = 0; Thread.Sleep(350); }
      if (last >= count - 1) return;
      for (var to = Math.Min(count - 1, last + rows); atRow < to; atRow++) Key(sight.Grid, DOWN); Thread.Sleep(600);
    }
  }

  static void Do(string[] parts) {
    var rest = parts.Skip(1).ToArray();
    switch (parts[0]) {
      case "solid": Plain(); Solid(); Whole(); ShotView("", "3-D View"); break;
      case "stories": Stories(); break;
      case "plans": Plans(); break;
      case "materials": Listed("Define Materials", 0, "Material Properties", "Show Material...", true, rest); break;
      case "sections": Sections(rest); break;
      case "diaphragms": Listed("Define Diaphragm", 0, "Diaphragms", "Show Diaphragm", true, rest); break;
      case "mass": Listed("Mass Source", 1, "P-Delta Options", "Show Mass Source...", true, rest); break;
      case "patterns": Listed("Define Load Patterns", 1, "Shell Uniform Load Sets", "Lateral Load...", false, rest); break;
      case "cases": Cases(); break;
      case "combos": Listed("Load Combinations", 0, "Load Combinations", "Show Combo...", true, rest); break;
      case "tables": Tabled(rest[0], rest.Skip(1).ToArray()); break;
      case "shape": Shape(rest[0], rest[1]); break;
      case "diagram": Diagram(rest[0], rest[1], rest[2]); break;
      case "plots": Plots(rest); break;
      default: throw new Exception("Paso desconocido: " + parts[0] + ".");
    }
  }

  public static void Run(string[] plan, string into, string asked) {
    try {
      folder = into; stop = asked; standing = new List<IntPtr>(); main = Attach();
      if (!IsWindowEnabled(main)) throw new Exception("ETABS tiene una ventana abierta. Ciérrala y vuelve a exportar.");
      if (IsIconic(main)) { ShowWindowAsync(main, 9); Thread.Sleep(1000); }
      standing = Windows(); var stopped = false;
      for (step = 0; step < plan.Length && !stopped; step++) {
        Say("STEP", step.ToString());
        try { Check(); Do(plan[step].Split('\t')); } catch (Stopped) { stopped = true; Recover(); } catch (Exception error) { Say("NOTE", step.ToString(), error.Message); Recover(); }
      }
      if (viewed) try { Plain(); Solid(); Whole(); } catch (Exception error) { Recover(); Say("NOTE", "-1", error.Message); }
      var tabs = Inside(main).FirstOrDefault(child => Is(child, "SysTabControl32")); if (tabs != IntPtr.Zero && plan.Any(line => line.StartsWith("tables"))) Tell(tabs, 0x1330, 0, 0);
      Say(stopped ? "STOPPED" : "DONE");
    } catch (Exception error) { Say("FAIL", error.Message); }
  }
}
'@
[ModelCapture]::Run([System.IO.File]::ReadAllLines($Plan), $Folder, $Stop) }
catch { [Console]::WriteLine("FAIL${'`'}t" + ($_.Exception.Message -replace '\s+', ' ')) }
`;
